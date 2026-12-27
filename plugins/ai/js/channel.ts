/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Which chat is open. Only the three messages above a reply need it.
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

const CHANNEL_ID_GETTERS = [
	'getSelectedChannelId',
	'getCurrentlySelectedChannelId',
	'getChannelId',
]

/** The chat on screen, or null when none is. */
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
