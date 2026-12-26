/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Which chat is open, and what the plugin needs to know about it.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'

type Any = Record<string, any>

export interface ChannelInfo {
	id: string
	name: string
	/** Null for a DM or a group DM: those are opened without a server. */
	guildId: string | null
}

interface StoreShape {
	getChannelId?: () => string | null
	getChannel?: (id: string) => Any | undefined
}

function store(name: string): StoreShape | undefined {
	try {
		return (Stores as unknown as Record<string, StoreShape>)[name]
	} catch {
		return undefined
	}
}

/** The id Discord's module callers are asked for by name, when the stores miss. */
const CHANNEL_ID_GETTERS = [
	'getSelectedChannelId',
	'getCurrentlySelectedChannelId',
	'getChannelId',
]

let saidWhich: string | null = null

/**
 * The chat on screen. Every way of asking is tried, and the one that answered
 * is logged once, so a build that answers differently shows up in the log
 * rather than as a calendar that thinks no chat is open.
 */
export function selectedChannelId(): string | null {
	for (const name of ['SelectedChannelStore', 'ChannelStore']) {
		try {
			const id = store(name)?.getChannelId?.()
			if (typeof id === 'string' && id) {
				noteSource(`Stores.${name}`)
				return id
			}
		} catch (error) {
			noteError(`channel: ${name}`, error)
		}
	}

	for (const getter of CHANNEL_ID_GETTERS) {
		try {
			const found = lookupModule(withProps(getter))[0] as Any | undefined
			const call = found?.[getter]
			if (typeof call === 'function') {
				const id = call()
				if (typeof id === 'string' && id) {
					noteSource(`module.${getter}`)
					return id
				}
			}
		} catch (error) {
			noteError(`channel: ${getter}`, error)
		}
	}

	return null
}

function noteSource(source: string): void {
	if (saidWhich === source) return
	saidWhich = source
	log(`the open chat is read from ${source}`)
}

export function channelInfo(id: string): ChannelInfo | null {
	try {
		const channel = store('ChannelStore')?.getChannel?.(id)
		if (!channel) return null
		const guildId = channel.guild_id ?? channel.guildId ?? null
		const name =
			typeof channel.name === 'string' && channel.name.trim()
				? channel.name.trim()
				: 'this chat'
		return {
			id,
			name,
			guildId: typeof guildId === 'string' && guildId ? guildId : null,
		}
	} catch (error) {
		noteError('channel: reading the chat', error)
		return null
	}
}
