/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * What there is to search: the servers he is in, the DMs and group DMs, and the
 * names a result row shows. Every store is asked defensively and a miss is
 * logged, because the store names are the one part of this that a different
 * build can change.
 */
import { Stores } from '@valenced/discord/flux'
import { log, noteError } from './log'
import { guildTargetsFrom } from './results'
import type { GuildTarget } from './results'

type Any = Record<string, any>

function store<T>(name: string): T | undefined {
	try {
		return (Stores as unknown as Record<string, T | undefined>)[name]
	} catch (error) {
		noteError(`store ${name}`, error)
		return undefined
	}
}

/** Every server he is in, by name. */
export function guildTargets(): GuildTarget[] {
	const guilds = store<{ getGuilds?: () => Any }>('GuildStore')
	let record: Any = {}
	try {
		record = guilds?.getGuilds?.() ?? {}
	} catch (error) {
		noteError('guilds', error)
	}
	const list = guildTargetsFrom(record)
	if (list.length === 0) log('no servers were readable from the guild store')
	return list
}

/** Where a DM list is asked for, in the order the app is most likely to answer. */
const DM_METHODS = [
	'getSortedPrivateChannels',
	'getPrivateChannelIds',
	'getPrivateChannels',
	'getChannels',
]

/** One entry of a DM list, in whatever shape the store gave it. */
function idOf(entry: unknown): string | null {
	if (typeof entry === 'string' && entry) return entry
	if (entry && typeof entry === 'object') {
		const holder = entry as { id?: unknown; channelId?: unknown }
		if (typeof holder.id === 'string' && holder.id) return holder.id
		if (typeof holder.channelId === 'string' && holder.channelId) return holder.channelId
	}
	return null
}

/**
 * Collects DM channel ids out of an answer of any shape: a list of ids, a list
 * of channels, or an object of channels keyed by id, nested as deep as the store
 * nests them.
 */
function collectDms(value: unknown, into: string[], depth = 0): void {
	if (depth > 4 || value == null) return
	if (Array.isArray(value)) {
		for (const entry of value) {
			if (typeof entry === 'string') {
				// A bare id is only a DM if the channel it names says so.
				if (isDirectChannel(entry)) into.push(entry)
				continue
			}
			const id = idOf(entry)
			if (id && isDirect(entry)) into.push(id)
			else collectDms(entry, into, depth + 1)
		}
		return
	}
	if (typeof value === 'object') {
		for (const entry of Object.values(value as Record<string, unknown>)) {
			const id = idOf(entry)
			if (id && typeof entry !== 'string' && isDirect(entry)) into.push(id)
			else collectDms(entry, into, depth + 1)
		}
	}
}

/** Whether the channel with this id is a DM or a group DM. */
function isDirectChannel(id: string): boolean {
	try {
		const channel = store<{ getChannel?: (id: string) => unknown }>('ChannelStore')?.getChannel?.(
			id,
		)
		return isDirect(channel)
	} catch {
		return false
	}
}

/** A DM (1) or a group DM (3), the two kinds that are not in a server. */
function isDirect(entry: unknown): boolean {
	if (!entry || typeof entry !== 'object') return false
	const type = (entry as { type?: unknown }).type
	return type === 1 || type === 3
}

let saidDms = ''

/**
 * The DM and group DM channels, most recently active first.
 *
 * The store that holds them is not the same on every build, so every method
 * that could hand them over is tried and the one that answered is logged. When
 * nothing answers, the log names everything that was asked, which is the only
 * way to see why a picker came up empty on his phone.
 */
export function dmChannelIds(limit = 200): string[] {
	const channels = store<Record<string, unknown>>('ChannelStore')
	const found: string[] = []
	const tried: string[] = []

	if (channels) {
		for (const method of DM_METHODS) {
			const call = (channels as Record<string, unknown>)[method]
			if (typeof call !== 'function') continue
			tried.push(method)
			try {
				const answer = (call as () => unknown).call(channels)
				const ids: string[] = []
				collectDms(answer, ids)
				for (const id of ids) {
					if (!found.includes(id)) found.push(id)
				}
				if (found.length > 0) {
					if (saidDms !== method) {
						saidDms = method
						log(`DMs: ${found.length} chats from ChannelStore.${method}`)
					}
					break
				}
			} catch (error) {
				noteError(`DMs: ChannelStore.${method}`, error)
			}
		}
	}

	if (found.length === 0) {
		const asked = tried.length > 0 ? tried.join(', ') : 'nothing to ask'
		const note = `none:${asked}`
		if (saidDms !== note) {
			saidDms = note
			log(`DMs: no chats found (ChannelStore: ${asked})`)
		}
		return []
	}

	return found.slice(0, limit)
}

/**
 * The rows the Blocked DMs picker shows: one per DM or group DM, named the way
 * a result row names it, so a chat is recognisable in both places.
 */
export function dmChoices(): { id: string; name: string }[] {
	const rows: { id: string; name: string }[] = []
	for (const id of dmChannelIds()) {
		const { channel } = placeFor(null, id)
		rows.push({ id, name: channel })
	}
	return rows
}

interface ChannelLike {
	id?: string
	name?: string
	type?: number
	recipients?: string[]
}

function userName(id: string): string | null {
	const users = store<{ getUser?: (id: string) => Any }>('UserStore')
	try {
		const user = users?.getUser?.(id)
		if (!user) return null
		const name =
			typeof user.globalName === 'string' && user.globalName
				? user.globalName
				: typeof user.global_name === 'string' && user.global_name
					? user.global_name
					: typeof user.username === 'string'
						? user.username
						: null
		return name
	} catch (error) {
		noteError('user name', error)
		return null
	}
}

/** The two labels on a result: where it is, and which chat inside it. */
export function placeFor(
	guildId: string | null,
	channelId: string,
): { place: string; channel: string } {
	let channel: ChannelLike | undefined
	try {
		channel = store<{ getChannel?: (id: string) => ChannelLike }>(
			'ChannelStore',
		)?.getChannel?.(channelId)
	} catch (error) {
		noteError('channel', error)
	}

	const type = channel?.type
	if (type === 1) {
		const who = channel?.recipients?.[0] ? userName(channel.recipients[0]) : null
		return { place: 'DM', channel: who ?? 'Direct message' }
	}
	if (type === 3) {
		return { place: 'Group DM', channel: channel?.name?.trim() || 'Group DM' }
	}

	let guildName = 'Server'
	if (guildId) {
		try {
			const guild = store<{ getGuild?: (id: string) => Any }>('GuildStore')?.getGuild?.(
				guildId,
			)
			if (guild && typeof guild.name === 'string' && guild.name.trim()) {
				guildName = guild.name.trim()
			}
		} catch (error) {
			noteError('guild name', error)
		}
	}
	const name = channel?.name?.trim()
	return { place: guildName, channel: name ? `#${name}` : 'a channel' }
}
