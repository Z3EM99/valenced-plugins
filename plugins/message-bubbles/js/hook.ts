/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one hook in JavaScript: the chat list builds every message row through
 * RowManager.generate, and that is where a message's text colour is decided. It is
 * the route his Role Text Color plugin uses, so it is the route this plugin uses for
 * the same feature, and the settings screen only offers the switch once the hook is
 * really on. A hook that cannot attach is reported, not papered over.
 */

import { log, noteError } from './log'
import { roleRow } from './role'
import { Stores, filters, getModules, instead } from './runtime'
import { settings } from './store'

export type HookState = 'pending' | 'attached' | 'failed'

let state: HookState = 'pending'
let why = ''

/** Whether the row hook is on, still being looked for, or could not be attached. */
export function rowHookState(): HookState {
	return state
}

/** The reason it failed, for the log. */
export function rowHookReason(): string {
	return why
}

function failed(reason: string): void {
	if (state === 'attached') return
	state = 'failed'
	why = reason
	log(`role text: ${reason}`)
}

export function attachRowHook(cleanup: (fn: () => void) => void): void {
	let withName: any
	try {
		withName = (filters as any)?.withName
	} catch (error) {
		noteError('filters', error)
		withName = undefined
	}

	if (typeof withName !== 'function') {
		failed('the module finders are not reachable, so rows cannot be coloured')
		return
	}

	let unsubscribe: any
	try {
		unsubscribe = getModules(withName('RowManager'), (module: any) => {
			try {
				const Rows = typeof module === 'function' ? module : module?.default
				const prototype = Rows?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					failed('RowManager has no generate to hook')
					return
				}

				const undo = instead(
					prototype,
					'generate',
					function (this: unknown, args: any[], original: any) {
						const row = original.apply(this, args)
						try {
							return roleRow(row, settings(), Stores).row
						} catch (error) {
							noteError('role row', error)
							return row
						}
					},
				)
				if (typeof undo === 'function') cleanup(undo)

				state = 'attached'
				log('role text: message rows follow the author top role')
			} catch (error) {
				noteError('role hook', error)
				failed('the row hook could not be attached')
			}
		})
		if (typeof unsubscribe === 'function') cleanup(unsubscribe)
	} catch (error) {
		noteError('role find', error)
		failed('looking for the row builder failed')
		return
	}

	// The chat list may not have been built yet when a plugin starts. If the module
	// never arrives, say so once rather than leaving a switch on the screen for a
	// hook that is not there.
	try {
		const timer = setTimeout(() => {
			if (state === 'pending') failed('the row builder never appeared')
		}, 8000)
		if (timer && typeof (timer as any).unref === 'function') (timer as any).unref()
	} catch {
		// No timers: the state stays as it is.
	}
}
