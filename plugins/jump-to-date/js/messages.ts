/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Finding the first message of a day.
 *
 * Discord's REST API takes `after` as a snowflake and answers with the messages
 * that follow it, so the day's first message is one request away. The client's
 * own authenticated HTTP module is used rather than a token of our own: it is
 * the same client the app uses for every other request, so there is nothing to
 * keep, nothing to refresh, and no second session for Discord to notice.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { pickFirstOfDay } from './pick'
import { addDays, snowflakeFor } from './time'

type Any = Record<string, any>

interface Http {
	get(options: Any): Promise<{ body?: Any }>
}

export type DayLookup =
	| { kind: 'found'; messageId: string; at: number; scanned: number }
	| { kind: 'empty' }
	| { kind: 'error'; message: string }

/**
 * How many messages one request may bring back. The first message of the day is
 * the lowest id in the answer whatever order the API sorts it in, so a full
 * page is asked for and the lowest id wins: a single-message request would be
 * right only if the API's order for `after` is the one we assume.
 */
const PAGE = 100
const TIMEOUT_MS = 15000

let cachedHttp: Http | undefined
let cachedMessages: ((channelId: string) => string) | undefined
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

/** The app's own endpoint builder, when this build has one. */
function messagesUrl(): ((channelId: string) => string) | undefined {
	if (cachedMessages) return cachedMessages
	try {
		const found = lookupModule(withProps('Endpoints', 'ME'))[0] as Any | undefined
		const build = found?.Endpoints?.MESSAGES
		if (typeof build === 'function') {
			cachedMessages = build as (channelId: string) => string
			return cachedMessages
		}
	} catch (error) {
		noteError('endpoints lookup', error)
	}
	return undefined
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

/** What went wrong, in a line he can act on. */
export function describeFailure(error: unknown): string {
	const failure = error as Any
	const status =
		failure?.status ??
		failure?.statusCode ??
		failure?.response?.status ??
		failure?.body?.code
	const body = failure?.body ?? failure?.response?.body
	const message = typeof body?.message === 'string' ? body.message : ''

	if (status === 403 || /missing access|no access/i.test(message)) {
		return 'You cannot read this chat’s history.'
	}
	if (status === 429 || /rate limit/i.test(message)) {
		return 'Discord is asking to slow down. Try again in a moment.'
	}
	if (status === 404) return 'That chat is not available any more.'
	if (/no answer in time/i.test(String(failure?.message ?? ''))) {
		return 'Discord did not answer. Check the connection and try again.'
	}
	if (message) return message
	const fallback = failure?.message
	if (typeof fallback === 'string' && fallback) return fallback
	return 'Discord refused the request.'
}

/** The first message sent on the local day that starts at `dayStart`. */
export async function firstMessageOfDay(
	channelId: string,
	dayStart: number,
): Promise<DayLookup> {
	const client = http()
	if (!client?.get) {
		return { kind: 'error', message: 'The app’s request module was not found.' }
	}

	const build = messagesUrl()
	const url = build ? build(channelId) : `/channels/${channelId}/messages`
	// The next day's start, not twenty-four hours on: two days a year are 23 and
	// 25 hours long in Cairo, and a message at 23:30 must not fall outside.
	const dayEnd = addDays(dayStart, 1)

	try {
		const answer = await withTimeout(
			client.get({
				url,
				// One millisecond before midnight, so a message sent at exactly
				// 00:00:00.000 is inside the day rather than before it.
				query: { after: snowflakeFor(dayStart - 1), limit: PAGE },
			}),
		)
		const body = answer?.body
		const list: Any[] = Array.isArray(body) ? body : []
		if (list.length === 0) {
			log(`no message after ${new Date(dayStart).toDateString()}`)
			return { kind: 'empty' }
		}

		const first = pickFirstOfDay(list, dayStart, dayEnd)
		if (!first) {
			log(`no message on ${new Date(dayStart).toDateString()} (${list.length} read)`)
			return { kind: 'empty' }
		}

		log(
			`${new Date(dayStart).toDateString()}: first message ${first.id} of ${list.length} read`,
		)
		return { kind: 'found', messageId: first.id, at: first.at, scanned: list.length }
	} catch (error) {
		noteError('messages', error)
		return { kind: 'error', message: describeFailure(error) }
	}
}
