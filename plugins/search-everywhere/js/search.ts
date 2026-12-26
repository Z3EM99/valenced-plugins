/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * Asking Discord. Servers are asked one guild at a time, in small batches,
 * because the API has no answer for "every server at once"; every DM is asked
 * in a single request where the build has that endpoint, and one channel at a
 * time where it does not.
 *
 * The client's own authenticated HTTP module is used rather than a token of our
 * own, so there is nothing to keep and nothing for Discord to notice. Searches
 * are capped and paced: a phone that asks a hundred servers at once gets rate
 * limited, and a search that never returns is worse than one that says it
 * stopped.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { hitsFromGroups, mergeHits } from './results'
import type { GuildTarget, Hit } from './results'
import { dmChannelIds } from './targets'

type Any = Record<string, any>

interface Http {
	get(options: Any): Promise<{ body?: Any }>
	post?(options: Any): Promise<{ body?: Any }>
}

/** How many messages one request may bring back. */
const PAGE = 25
/** How many servers are asked at the same time. Two keeps Discord calm. */
const GUILD_BATCH = 2
/** The least time between two requests, however many are in flight. */
const GAP_MS = 350
/** How long a 429 stops every request, when Discord does not say. */
const COOLDOWN_MS = 1500
/** The most servers one search will ask, however many he is in. */
export const MAX_GUILDS = 150
/** The most DMs asked one at a time, when the single request is not there. */
const MAX_DM_CHANNELS = 40
/** How long a server search may run before it reports what it has. */
export const BUDGET_MS = 30000
const TIMEOUT_MS = 12000

let cachedHttp: Http | undefined
let looked = false

function http(): Http | undefined {
	if (looked) return cachedHttp
	looked = true
	try {
		const found = lookupModule(withProps('HTTP', 'patch'))[0] as Any | undefined
		cachedHttp = found?.HTTP as Http | undefined
		if (!cachedHttp) log('the app HTTP module was not found')
	} catch (error) {
		noteError('http lookup', error)
		cachedHttp = undefined
	}
	return cachedHttp
}

let cachedEndpoints: Any | undefined
let lookedEndpoints = false

function endpoints(): Any | undefined {
	if (lookedEndpoints) return cachedEndpoints
	lookedEndpoints = true
	try {
		const found = lookupModule(withProps('Endpoints', 'ME'))[0] as Any | undefined
		cachedEndpoints = found?.Endpoints as Any | undefined
	} catch (error) {
		noteError('endpoints lookup', error)
		cachedEndpoints = undefined
	}
	return cachedEndpoints
}

function guildSearchUrl(guildId: string): string {
	const build = endpoints()?.SEARCH_GUILD
	if (typeof build === 'function') {
		try {
			const url = build(guildId)
			if (typeof url === 'string' && url) return url
		} catch (error) {
			noteError('guild search url', error)
		}
	}
	return `/guilds/${guildId}/messages/search`
}

function channelSearchUrl(channelId: string): string {
	const build = endpoints()?.SEARCH_CHANNEL ?? endpoints()?.MESSAGES_SEARCH
	if (typeof build === 'function') {
		try {
			const url = build(channelId)
			if (typeof url === 'string' && url) return url
		} catch (error) {
			noteError('channel search url', error)
		}
	}
	return `/channels/${channelId}/messages/search`
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('no answer in time')), TIMEOUT_MS)
		work.then(
			value => {
				clearTimeout(timer)
				resolve(value)
			},
			error => {
				clearTimeout(timer)
				reject(error)
			},
		)
	})
}

function statusOf(error: unknown): number | null {
	const failure = error as Any
	const status =
		failure?.status ??
		failure?.statusCode ??
		failure?.response?.status ??
		failure?.body?.code
	return typeof status === 'number' ? status : null
}

/** How long Discord asked to wait, in milliseconds, when it says so. */
function retryAfterMs(error: unknown): number | null {
	const failure = error as Any
	const body = failure?.body ?? failure?.response?.body
	const seconds = body?.retry_after ?? failure?.retry_after
	if (typeof seconds === 'number' && Number.isFinite(seconds)) {
		return Math.min(4000, Math.max(250, Math.round(seconds * 1000)))
	}
	return null
}

function wait(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Space the requests out, and hold every one of them while Discord is asking
 * for a pause. Without this the plugin trips the search limit, and the time it
 * spends recovering is time it should have spent asking the other servers.
 */
let nextStart = 0
let cooldownUntil = 0

async function pace(): Promise<void> {
	const now = Date.now()
	const at = Math.max(now, nextStart, cooldownUntil)
	nextStart = at + GAP_MS
	if (at > now) await wait(at - now)
}

function coolDown(ms: number): void {
	cooldownUntil = Math.max(cooldownUntil, Date.now() + ms)
	log(`servers: pausing ${Math.round(ms / 100) / 10}s after a rate limit`)
}

/** What went wrong, in a line he can act on. */
export function describeFailure(error: unknown): string {
	const status = statusOf(error)
	const failure = error as Any
	const body = failure?.body ?? failure?.response?.body
	const message = typeof body?.message === 'string' ? body.message : ''

	if (status === 429 || /rate limit/i.test(message)) {
		return 'Discord is asking to slow down. Try again in a moment.'
	}
	if (status === 403 || /missing access|no access/i.test(message)) {
		return 'Discord refused the search: no access to those chats.'
	}
	if (status === 401) return 'Discord did not accept the request. Reload the app.'
	if (/no answer in time/i.test(String(failure?.message ?? ''))) {
		return 'Discord did not answer. Check the connection and try again.'
	}
	if (message) return message
	const fallback = failure?.message
	if (typeof fallback === 'string' && fallback) return fallback
	return 'Discord refused the search.'
}

export interface GuildAnswer {
	hits: Hit[]
	ok: boolean
}

/** One server's answer, retried once if Discord asks to slow down. */
export async function searchGuild(guildId: string, query: string): Promise<GuildAnswer> {
	const client = http()
	if (!client?.get) return { hits: [], ok: false }

	for (let attempt = 0; attempt < 2; attempt++) {
		await pace()
		try {
			const answer = await withTimeout(
				client.get({
					url: guildSearchUrl(guildId),
					query: {
						content: query,
						sort_by: 'timestamp',
						sort_order: 'desc',
						offset: 0,
						limit: PAGE,
					},
				}),
			)
			const body = answer?.body
			return { hits: hitsFromGroups(body?.messages), ok: true }
		} catch (error) {
			if (statusOf(error) === 429 && attempt === 0) {
				coolDown(retryAfterMs(error) ?? COOLDOWN_MS)
				continue
			}
			// A server the search cannot reach is not a failed search: Discord
			// answers 403 for guilds with no index or no permission, and the
			// others still count.
			const status = statusOf(error)
			// Only the status is written: a server's own error text can echo the
			// search, and the search is never logged.
			if (status !== 403 && status !== 404) {
				log(`search ${guildId} failed: ${status ?? 'no answer'}`)
			}
			return { hits: [], ok: false }
		}
	}
	return { hits: [], ok: false }
}

export interface ServerRun {
	hits: Hit[]
	done: number
	total: number
	failed: number
	stopped: boolean
}

/**
 * Every server, in batches, reporting as it goes so the sheet fills up rather
 * than waiting for the last one.
 */
export async function searchServers(
	guilds: GuildTarget[],
	query: string,
	onProgress: (done: number, total: number, hits: Hit[]) => void,
	cancelled: () => boolean,
): Promise<ServerRun> {
	const total = Math.min(guilds.length, MAX_GUILDS)
	// Only the servers inside the cap are ever asked.
	const asked = guilds.slice(0, total)
	const started = Date.now()
	let hits: Hit[] = []
	let done = 0
	let failed = 0
	let stopped = false

	for (let index = 0; index < total; index += GUILD_BATCH) {
		if (cancelled()) {
			stopped = true
			break
		}
		if (Date.now() - started > BUDGET_MS) {
			log(`servers: stopped after ${done} of ${total} (time budget)`)
			stopped = true
			break
		}

		const batch = asked.slice(index, index + GUILD_BATCH)
		const answers = await Promise.all(batch.map(guild => searchGuild(guild.id, query)))
		const fresh: Hit[] = []
		for (const answer of answers) {
			if (answer.ok) fresh.push(...answer.hits)
			else failed++
		}
		done += batch.length
		hits = mergeHits(hits, fresh)
		onProgress(done, total, hits)
	}

	if (guilds.length > total) log(`servers: ${guilds.length} in all, ${total} asked`)
	return { hits, done, total, failed, stopped }
}

export interface DmRun {
	hits: Hit[]
	ok: boolean
	how: string
}

/** Every DM at once where this build has that endpoint. */
export async function searchDms(query: string, blocked: string[] = []): Promise<DmRun> {
	const client = http()
	if (!client) return { hits: [], ok: false, how: 'none' }

	if (typeof client.post === 'function') {
		try {
			const answer = await withTimeout(
				client.post({
					url: '/users/@me/messages/search/tabs',
					body: {
						tabs: {
							messages: {
								sort_by: 'timestamp',
								sort_order: 'desc',
								content: query,
								cursor: null,
								limit: PAGE,
							},
						},
						track_exact_total_hits: false,
					},
				}),
			)
			const groups = answer?.body?.tabs?.messages?.messages
			if (Array.isArray(groups)) {
				log(`DMs: one request, ${groups.length} group(s)`)
				return { hits: hitsFromGroups(groups), ok: true, how: 'tabs' }
			}
			log('DMs: the one-request answer had no messages list')
		} catch (error) {
			noteError('dm tabs', error)
		}
	}

	// The one request is not on this build: ask the most recent DMs, a few at a
	// time, and say which way it went in the log.
	const left = new Set(blocked)
	const ids = dmChannelIds(MAX_DM_CHANNELS).filter(id => !left.has(id))
	if (ids.length === 0) return { hits: [], ok: false, how: 'none' }
	log(`DMs: asking ${ids.length} chats one at a time`)

	let hits: Hit[] = []
	let failed = 0
	for (let index = 0; index < ids.length; index += GUILD_BATCH) {
		const batch = ids.slice(index, index + GUILD_BATCH)
		const answers = await Promise.all(batch.map(id => searchChannel(id, query)))
		for (const answer of answers) {
			if (answer.ok) hits = mergeHits(hits, answer.hits)
			else failed++
		}
	}
	if (failed > 0) log(`DMs: ${failed} of ${ids.length} did not answer`)
	return { hits, ok: hits.length > 0 || failed < ids.length, how: 'channels' }
}

/** One chat's answer, the same shape a server gives. */
export async function searchChannel(channelId: string, query: string): Promise<GuildAnswer> {
	const client = http()
	if (!client?.get) return { hits: [], ok: false }
	try {
		const answer = await withTimeout(
			client.get({
				url: channelSearchUrl(channelId),
				query: {
					content: query,
					sort_by: 'timestamp',
					sort_order: 'desc',
					offset: 0,
					limit: PAGE,
				},
			}),
		)
		return { hits: hitsFromGroups(answer?.body?.messages), ok: true }
	} catch (error) {
		const status = statusOf(error)
		if (status !== 403 && status !== 404) {
			log(`search ${channelId} failed: ${status ?? 'no answer'}`)
		}
		return { hits: [], ok: false }
	}
}
