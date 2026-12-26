/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Which chat is open. The chip only ever appears in the chat the message went
 * to: five seconds is long enough to open another chat, and an Undo there would
 * reach back into a conversation he is no longer looking at.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { noteError } from './log'

type Any = Record<string, any>

interface StoreShape {
	getChannelId?: () => string | null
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

/**
 * The chat on screen, or null when this build answers none of the ways the
 * plugin knows. Null is not fatal: the chip is simply not drawn, which is the
 * safe half of the mistake.
 */
export function selectedChannelId(): string | null {
	for (const name of ['SelectedChannelStore', 'ChannelStore']) {
		try {
			const id = store(name)?.getChannelId?.()
			if (typeof id === 'string' && id) return id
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
				if (typeof id === 'string' && id) return id
			}
		} catch (error) {
			noteError(`channel: ${getter}`, error)
		}
	}

	return null
}
