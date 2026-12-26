/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The shape of a result, and the small pure steps that turn Discord's answers
 * into one list: read the groups, drop the repeats, keep the newest first, and
 * stop at a length a phone can show. Nothing here touches the app, so it is all
 * testable on its own.
 */
import { contentOf } from './format'

/** One message found, with everything a row needs. */
export interface Hit {
	/** The message's id: unique with its channel. */
	id: string
	channelId: string
	/** Null for a DM or a group DM. */
	guildId: string | null
	author: string
	content: string
	/** When it was sent, in milliseconds. */
	at: number
}

/** A server the search will ask. */
export interface GuildTarget {
	id: string
	name: string
}

/** The two switches, read as one answer. */
export interface Scopes {
	servers: boolean
	dms: boolean
}

export function scopesFrom(settings: { servers?: unknown; dms?: unknown }): Scopes {
	return { servers: settings.servers !== false, dms: settings.dms !== false }
}

/** The servers to ask, from whatever the guild store hands back. */
export function guildTargetsFrom(record: unknown): GuildTarget[] {
	if (!record || typeof record !== 'object') return []
	const targets: GuildTarget[] = []
	for (const [key, value] of Object.entries(record as Record<string, unknown>)) {
		if (!value || typeof value !== 'object') continue
		const guild = value as { id?: unknown; name?: unknown }
		const id = typeof guild.id === 'string' && guild.id ? guild.id : key
		if (!id) continue
		const name =
			typeof guild.name === 'string' && guild.name.trim() ? guild.name.trim() : 'Server'
		targets.push({ id, name })
	}
	targets.sort((a, b) => a.name.localeCompare(b.name))
	return targets
}

/** One message from Discord's search answer, or null when it is not one. */
export function hitFromMessage(raw: unknown): Hit | null {
	if (!raw || typeof raw !== 'object') return null
	const message = raw as {
		id?: unknown
		channel_id?: unknown
		guild_id?: unknown
		author?: { global_name?: unknown; username?: unknown }
		timestamp?: unknown
		content?: unknown
		attachments?: unknown
		sticker_items?: unknown
		embeds?: unknown
	}
	const id = typeof message.id === 'string' ? message.id : ''
	const channelId = typeof message.channel_id === 'string' ? message.channel_id : ''
	if (!id || !channelId) return null

	const name =
		typeof message.author?.global_name === 'string' && message.author.global_name
			? message.author.global_name
			: typeof message.author?.username === 'string' && message.author.username
				? message.author.username
				: 'Unknown'
	const at = typeof message.timestamp === 'string' ? Date.parse(message.timestamp) : Number.NaN

	return {
		id,
		channelId,
		guildId: typeof message.guild_id === 'string' && message.guild_id ? message.guild_id : null,
		author: name,
		content: contentOf(message),
		at: Number.isFinite(at) ? at : 0,
	}
}

/**
 * Discord answers with groups: the message that matched, then the messages
 * around it. Only the first of each group is a result, so a chat is not filled
 * with context he did not search for.
 */
export function hitsFromGroups(groups: unknown): Hit[] {
	if (!Array.isArray(groups)) return []
	const hits: Hit[] = []
	for (const group of groups) {
		const raw = Array.isArray(group) ? group[0] : group
		const hit = hitFromMessage(raw)
		if (hit) hits.push(hit)
	}
	return hits
}

export function hitKey(hit: Hit): string {
	return `${hit.channelId}:${hit.id}`
}

/** Newest first, one row per message. */
export function tidy(hits: Hit[]): Hit[] {
	const seen = new Set<string>()
	const kept: Hit[] = []
	for (const hit of hits) {
		const key = hitKey(hit)
		if (seen.has(key)) continue
		seen.add(key)
		kept.push(hit)
	}
	kept.sort((a, b) => b.at - a.at)
	return kept
}

/** Adds one batch to what is already there, without repeats. */
export function mergeHits(hits: Hit[], more: Hit[]): Hit[] {
	if (more.length === 0) return hits
	return tidy([...hits, ...more])
}

/** Drops anything said in a chat he has left out of the search. */
export function keepUnblocked(hits: Hit[], blocked: string[]): Hit[] {
	if (blocked.length === 0) return hits
	const out = new Set(blocked)
	return hits.filter(hit => !out.has(hit.channelId))
}

export function capHits(hits: Hit[], max: number): Hit[] {
	return hits.length > max ? hits.slice(0, max) : hits
}
