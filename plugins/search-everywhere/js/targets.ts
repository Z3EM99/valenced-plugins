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

/** The DM and group DM channels, most recently active first. */
export function dmChannelIds(limit = 40): string[] {
	const channels = store<{
		getSortedPrivateChannels?: () => string[]
		getChannels?: () => Any
	}>('ChannelStore')

	try {
		const sorted = channels?.getSortedPrivateChannels?.()
		if (Array.isArray(sorted) && sorted.length > 0) {
			return sorted.filter(id => typeof id === 'string').slice(0, limit)
		}
	} catch (error) {
		noteError('private channels', error)
	}

	try {
		const all = channels?.getChannels?.() ?? {}
		const ids = Object.values(all)
			.filter((channel): channel is Any => {
				const type = (channel as Any)?.type
				return type === 1 || type === 3
			})
			.map(channel => String(channel.id))
		return ids.slice(0, limit)
	} catch (error) {
		noteError('channels', error)
		return []
	}
}

/** The DMs and group DMs, by name, for the picker in the settings page. */
export function dmChoices(limit = 200): Array<{ id: string; name: string }> {
	return dmChannelIds(limit).map(id => ({ id, name: placeFor(null, id).channel }))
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
