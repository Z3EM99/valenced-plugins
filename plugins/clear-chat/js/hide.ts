import { Stores } from '@valenced/discord/flux'
import { instead } from '@valenced/patcher'
import { isHidden } from './storage'

type Cleanup = (fn: () => void) => void

const channelIdOf = (collection: any): string => {
	if (!collection) return ''
	for (const key of ['channelId', 'id', '_channelId', 'guildId']) {
		const value = collection[key]
		if (typeof value === 'string' && value.length >= 10) return value
	}
	try {
		const ChannelStore = (Stores as any).ChannelStore
		for (const key of Object.keys(collection)) {
			const value = collection[key]
			if (typeof value !== 'string' || value.length < 10) continue
			if (ChannelStore?.getChannel?.(value)) return value
		}
	} catch {
		/* ignore */
	}
	return ''
}

/**
 * Filters the message collection Discord hands to the chat list.
 *
 * `MessageStore.getMessages(channelId)` returns a collection object, not an array,
 * so the filter goes on the collection's own methods: whatever the list uses to walk
 * it (toArray, extractAll, forEach) skips the hidden messages.
 */
function patchCollection(instance: any, cleanup: Cleanup, log: (m: string) => void) {
	let proto: any = null
	try {
		proto = Object.getPrototypeOf(instance)
	} catch {
		return
	}
	if (!proto || proto.__z3emHiddenPatched) return
	proto.__z3emHiddenPatched = true

	const ids = new WeakMap<object, string>()
	const channelOf = (self: any): string => {
		const known = ids.get(self)
		if (known !== undefined) return known
		const found = channelIdOf(self)
		ids.set(self, found)
		return found
	}

	for (const name of ['toArray', 'extractAll', 'extract', 'map', 'values', 'items']) {
		const original = proto[name]
		if (typeof original !== 'function') continue
		try {
			cleanup(
				instead(proto, name, (args, fn, self) => {
					const result = fn.apply(self, args)
					if (!Array.isArray(result)) return result
					const channelId = channelOf(self)
					if (!channelId) return result
					const kept = result.filter((message: any) => !isHidden(channelId, message))
					return kept.length === result.length ? result : kept
				}),
			)
			log(`ChannelMessages.${name}: filtering hidden messages`)
		} catch (error) {
			log(`could not patch ChannelMessages.${name}: ${String(error)}`)
		}
	}

	if (typeof proto.forEach === 'function') {
		try {
			cleanup(
				instead(proto, 'forEach', (args, fn, self) => {
					const channelId = channelOf(self)
					const callback = args[0]
					if (!channelId || typeof callback !== 'function') return fn.apply(self, args)
					const wrapped = (message: any, ...rest: any[]) =>
						isHidden(channelId, message) ? undefined : callback(message, ...rest)
					return fn.apply(self, [wrapped, ...args.slice(1)])
				}),
			)
			log('ChannelMessages.forEach: filtering hidden messages')
		} catch (error) {
			log(`could not patch ChannelMessages.forEach: ${String(error)}`)
		}
	}
}

/** Watches MessageStore so the collection can be patched the first time it appears. */
export function patchMessages(cleanup: Cleanup, log: (m: string) => void) {
	const store = (Stores as any).MessageStore
	if (!store || typeof store.getMessages !== 'function') {
		log('MessageStore.getMessages was not found')
		return
	}
	const watch = (target: any) => {
		cleanup(
			instead(target, 'getMessages', (args, original, self) => {
				const result = original.apply(self, args)
				if (result) patchCollection(result, cleanup, log)
				return result
			}),
		)
	}

	try {
		watch(store)
		log('MessageStore.getMessages: watching for the message collection')
	} catch (error) {
		try {
			// The method lives on the store's prototype; patch it there instead.
			watch(Object.getPrototypeOf(store))
			log('MessageStore.getMessages: watching on the prototype')
		} catch (second) {
			log(`could not patch MessageStore.getMessages: ${String(second)}`)
		}
	}
}

/** Asks the chat list to draw again after something was hidden. */
export function repaint() {
	const stores = Stores as any
	for (const name of ['MessageStore', 'ChannelStore', 'ReadStateStore']) {
		try {
			stores[name]?.emitChange?.()
		} catch {
			/* ignore */
		}
	}
	try {
		const Dispatcher = (stores as any).Dispatcher
		Dispatcher?.dispatch?.({ type: 'CHANNEL_UPDATES', channels: [] })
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
		return list.slice().reverse()
	} catch {
		return []
	}
}
