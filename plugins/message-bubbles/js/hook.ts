/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one hook in JavaScript: the chat list builds every message row through
 * RowManager.generate, and that is where a message's text colour is decided. It is
 * the route his Role Text Color plugin uses, so it is the route this plugin uses for
 * the same feature.
 *
 * That hook runs on every message row, so it is only on while the switch is on: it
 * is attached when the switch goes on and taken off when the switch goes off. With
 * the switch off there is nothing on the row builder at all, and rows cost what they
 * cost without the plugin.
 */

import { log, noteError } from './log'
import { roleRow } from './role'
import { Stores, filters, getModules, instead } from './runtime'
import { settings } from './store'

export type HookState = 'off' | 'pending' | 'attached' | 'failed'

let state: HookState = 'off'
let why = ''
let undo: (() => void) | null = null
/** Bumped on every change, so a lookup that finishes late cannot act on an old wish. */
let generation = 0

/** Whether the row hook is off, still being looked for, on, or could not be attached. */
export function rowHookState(): HookState {
	return state
}

/** The reason it failed, for the log and the settings row. */
export function rowHookReason(): string {
	return why
}

function failed(reason: string): void {
	state = 'failed'
	why = reason
	log(`role text: ${reason}`)
}

/** Takes the hook off the row builder, if it is on it. */
function detach(): void {
	generation++
	if (undo) {
		try {
			undo()
		} catch (error) {
			noteError('role unhook', error)
		}
		undo = null
	}
	if (state === 'attached') log('role text: the row hook is off')
	state = 'off'
	why = ''
}

function attach(): void {
	const mine = ++generation
	state = 'pending'
	why = ''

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

	try {
		getModules(withName('RowManager'), (module: any) => {
			// The switch may have gone off while this was being looked for.
			if (mine !== generation) return

			try {
				const Rows = typeof module === 'function' ? module : module?.default
				const prototype = Rows?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					failed('RowManager has no generate to hook')
					return
				}

				const undoHook = instead(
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
				undo = typeof undoHook === 'function' ? undoHook : null

				state = 'attached'
				why = ''
				log('role text: message rows follow the author top role')
			} catch (error) {
				noteError('role hook', error)
				failed('the row hook could not be attached')
			}
		})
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
			if (mine === generation && state === 'pending') failed('the row builder never appeared')
		}, 8000)
		if (timer && typeof (timer as any).unref === 'function') (timer as any).unref()
	} catch {
		// No timers: the state stays as it is.
	}
}

/**
 * What the switch asked for last time. Kept apart from the stored setting so a
 * second sync with the same answer costs nothing: 1.2.17 re-read the switch on every
 * settings write, and on his phone that ran the attach and the detach once a second.
 */
let wanted: boolean | null = null

/**
 * Puts the hook in line with the saved switch.
 *
 * This is the only way the hook moves: it reads the setting itself and does nothing
 * when the answer has not changed, so no amount of redrawing, re-applying or
 * repeated events can flap it on and off.
 */
export function syncRowHook(): void {
	let on = false
	try {
		on = settings().textRoleColor === true
	} catch {
		on = false
	}
	if (wanted === on) return
	wanted = on
	if (on) attach()
	else detach()
}

/** Takes the hook off for good, when the plugin stops. */
export function stopRowHook(): void {
	wanted = false
	if (state !== 'off') detach()
}
