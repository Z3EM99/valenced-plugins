/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Discord's own display name style picker is gated on a Nitro product, the way its themes and its app icons are. The
 * community plugin that spoofs Nitro opens its catalog by answering `canUserUse` for a short list of products; the
 * display name style product is not on that list, so it is opened here the same way, and only for the products whose
 * name says they are a display name style.
 *
 * Nothing is drawn by this plugin: the picker is Discord's own, and the style it applies is stored on the account by
 * Discord itself.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'

type Any = Record<string, any>

/** The product names that read like a display name style, and nothing else */
const NAME_STYLE = /NAME_?STYLE|DISPLAY_?NAME|PROFILE_?EFFECT/i

let opened: string[] = []

export function unlockNameStyles(cleanup: (undo: () => void) => void): void {
	try {
		getModules(withProps('canUserUse'), (catalog: Any) => {
			try {
				const original = catalog?.canUserUse
				if (typeof original !== 'function') return
				if ((catalog as Any).__customProfileOpen) return
				;(catalog as Any).__customProfileOpen = true
				const names = Object.keys(catalog).filter(key => NAME_STYLE.test(key))
				opened = names
				catalog.canUserUse = function (this: Any, ...args: unknown[]) {
					try {
						const product = args[0]
						if (product !== undefined && product !== null && product !== false) {
							for (const key of names) {
								if (catalog[key] === product) return true
							}
						}
					} catch {
						// Falls through to Discord's own answer.
					}
					return original.apply(this, args)
				}
				cleanup(() => {
					try {
						catalog.canUserUse = original
						delete (catalog as Any).__customProfileOpen
					} catch {
						// A catalog that cannot be put back stays open until the app restarts.
					}
				})
				log(names.length
					? `name styles: the product catalog is open for ${names.join(', ')}`
					: 'name styles: the catalog has no product that reads like a name style, the picker keeps its own gate')
			} catch (error) {
				noteError('name styles', error)
			}
		})
	} catch (error) {
		noteError('name styles', error)
	}
}

/** What was opened, for the log and for a check */
export function openedNameStyleProducts(): string[] {
	return opened
}
