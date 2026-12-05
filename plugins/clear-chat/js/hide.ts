import { Stores } from '@valenced/discord/flux'
import { instead } from '@valenced/patcher'
import { isHidden } from './storage'

type Cleanup = (fn: () => void) => void

/**
 * Filters one channel's messages out of what Discord hands to the chat list.
 *
 * The collection is Immutable-based: `filter` gives back the same kind of
 * collection, so nothing downstream sees a different shape. Every step falls back
 * to the untouched collection on any error: this runs inside a render, so it must
 * never throw.
 */
function filterCollection(collection: any, channelId: string): any {
	if (!collection || !channelId) return collection
	if (typeof collection.filter !== 'function') return collection
	try {
		const filtered = collection.filter((message: any) => {
			try {
				return !isHidden(channelId, message)
			} catch {
				return true
			}
		})
		return filtered ?? collection
	} catch {
		return collection
	}
}

/** Wraps MessageStore.getMessages so hidden messages never reach the list. */
export function patchMessages(cleanup: Cleanup, log: (m: string) => void) {
	let store: any = null
	try {
		store = (Stores as any).MessageStore
	} catch {
		store = null
	}
	if (!store || typeof store.getMessages !== 'function') {
		log('MessageStore.getMessages was not found')
		return
	}

	const handler = (args: any[], original: any, self: any) => {
		const result = original.apply(self, args)
		try {
			const channelId = String(args?.[0] ?? '')
			return filterCollection(result, channelId)
		} catch {
			return result
		}
	}

	try {
		cleanup(instead(store, 'getMessages', handler))
		log('MessageStore.getMessages: hiding messages for cleared chats')
	} catch (error) {
		// Nothing is patched when this fails: the plugin keeps its menus and settings,
		// and messages simply are not hidden.
		log(`could not wrap MessageStore.getMessages: ${String(error)}`)
	}
}

/** Asks the chat list to draw again after something was hidden. */
export function repaint() {
	try {
		const stores = Stores as any
		for (const name of ['MessageStore', 'ChannelStore', 'ReadStateStore']) {
			try {
				stores[name]?.emitChange?.()
			} catch {
				/* ignore */
			}
		}
	} catch {
		/* ignore */
	}
}

/** The messages of a channel as a plain array, newest first. */
export function messagesOf(channelId: string): any[] {
	try {
		const collection = (Stores as any).MessageStore?.getMessages?.(channelId)
		if (!collection) return []
		let list: any[] = []
		if (typeof collection.toArray === 'function') list = collection.toArray()
		else if (typeof collection.extractAll === 'function') list = collection.extractAll()
		else if (Array.isArray(collection)) list = collection
		return Array.isArray(list) ? list.slice().reverse() : []
	} catch {
		return []
	}
}
