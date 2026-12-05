import { instead } from '@valenced/patcher'
import { methodNames, shouldHide } from './core'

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
