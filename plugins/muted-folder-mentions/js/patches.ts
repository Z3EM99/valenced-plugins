import { instead } from '@valenced/patcher'
import { methodNames, shouldHide, zeroedGuildState } from './core'

const MENTION = /mention/i
const UNREAD = /unread/i
const BOOLEAN_NAME = /^(has|is|should)/i

type Cleanup = (fn: () => void) => void

/** Wraps every mention/unread method so muted servers inside folders read as empty. */
export function patchStore(
	store: any,
	storeName: string,
	cleanup: Cleanup,
	isOn: (name: string) => boolean,
	log: (message: string) => void,
) {
	if (!store) return
	const patched: string[] = []

	for (const name of methodNames(store)) {
		if (!MENTION.test(name) && !UNREAD.test(name)) continue
		if (typeof store[name] !== 'function') continue

		try {
			cleanup(
				instead(store, name, (args, original, self) => {
					if (!isOn(name)) return original.apply(self, args)

					const first = args[0]

					// A list of ids: drop the hidden ones, so an aggregate that sums
					// them (a folder badge) stops counting them.
					if (Array.isArray(first)) {
						const kept = first.filter(
							id => !(typeof id === 'string' && shouldHide(id)),
						)
						if (kept.length === first.length) return original.apply(self, args)
						return original.apply(self, [kept, ...args.slice(1)])
					}

					if (typeof first !== 'string' || !shouldHide(first)) {
						return original.apply(self, args)
					}

					return BOOLEAN_NAME.test(name) ? false : 0
				}),
			)
			patched.push(name)
		} catch (error) {
			log(`could not patch ${storeName}.${name}: ${String(error)}`)
		}
	}

	log(`${storeName}: patched ${patched.join(', ') || 'nothing'}`)
}

/**
 * Patches the one number the channel header shows.
 *
 * The header's back icon draws a badge from `getTotalMentionCount()`, a sum over
 * every guild, minus the mentions of the channel that is open. Nothing here takes
 * a guild id, so the count has to be reduced by the hidden servers' share instead.
 *
 * Call this before {@link patchGuildStates}: it keeps a reference to the untouched
 * guild-state map, and that map is the one it needs to read the real counts from.
 */
export function patchMentionTotal(
	store: any,
	storeName: string,
	cleanup: Cleanup,
	isMentionOn: () => boolean,
	log: (message: string) => void,
) {
	if (!store || typeof store.getTotalMentionCount !== 'function') return

	const rawStates =
		typeof store.getMutableGuildStates === 'function'
			? store.getMutableGuildStates.bind(store)
			: null
	if (!rawStates) return

	try {
		cleanup(
			instead(store, 'getTotalMentionCount', (args, original, self) => {
				const total = original.apply(self, args)
				if (!isMentionOn() || typeof total !== 'number') return total

				let hidden = 0
				const states = rawStates()
				if (!states || typeof states !== 'object') return total

				for (const id of Object.keys(states)) {
					if (!shouldHide(id)) continue
					hidden += Number(states[id]?.highImportanceMentionCount ?? 0)
				}

				return hidden > 0 ? Math.max(0, total - hidden) : total
			}),
		)
		log(`${storeName}: patched getTotalMentionCount (channel header badge)`)
	} catch (error) {
		log(`could not patch ${storeName}.getTotalMentionCount: ${String(error)}`)
	}
}

/**
 * Patches the guild-state map the server bar sums for a folder's own badge.
 *
 * A folder's badge is not one of the mention methods: the folder draws it by
 * reading `getMutableGuildStates()` and adding up every server inside it. Zeroing
 * the entries of the hidden servers is what removes the number on the folder.
 */
export function patchGuildStates(
	store: any,
	storeName: string,
	cleanup: Cleanup,
	isMentionOn: () => boolean,
	isUnreadOn: () => boolean,
	log: (message: string) => void,
) {
	if (!store || typeof store.getMutableGuildStates !== 'function') return

	try {
		cleanup(
			instead(store, 'getMutableGuildStates', (args, original, self) => {
				const states = original.apply(self, args)
				if (!isMentionOn() || !states || typeof states !== 'object') return states

				const hideUnread = isUnreadOn()
				const next: Record<string, any> = { ...states }
				let changed = false

				for (const id of Object.keys(next)) {
					if (!shouldHide(id)) continue
					const state = next[id]
					if (!state || typeof state !== 'object') continue
					next[id] = zeroedGuildState(state, hideUnread)
					changed = true
				}

				return changed ? next : states
			}),
		)
		log(`${storeName}: patched getMutableGuildStates (folder badge)`)
	} catch (error) {
		log(`could not patch ${storeName}.getMutableGuildStates: ${String(error)}`)
	}
}
