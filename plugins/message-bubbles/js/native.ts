/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The half that talks to the jar.
 *
 * This client draws no per-message view in JavaScript - the message list is a
 * native host component - so the bubble is painted on the Android side, where the
 * row's own view exists. The jar hooks the message view and sets a rounded
 * background on the message body; everything here is the two calls it accepts.
 *
 * The call shape is the one every native Valenced plugin uses: a synchronous
 * native method, named by the plugin id, with its arguments in an array.
 */

import { noteError, once } from './log'
import { native } from './runtime'
import { nativeStyle } from './style'
import type { Settings } from './store'

export const SET_STYLE = 'com.z3em99.message-bubbles.setStyle'
export const CLEAR = 'com.z3em99.message-bubbles.clear'

/** The bridge, or null when this build of the client has none. */
function bridge(): any {
	try {
		const call = (native as any)?.callNativeMethodSync
		return typeof call === 'function' ? call : null
	} catch {
		return null
	}
}

/** Sends the current settings to the jar, or clears the bubble when it is off. */
export function pushStyle(current: Settings): void {
	const call = bridge()
	if (!call) {
		once('no bridge', 'no native bridge in this client, so no bubble was sent')
		return
	}

	try {
		if (current.bubbleOn === false) call(CLEAR, [])
		else call(SET_STYLE, [nativeStyle(current)])
	} catch (error) {
		noteError('native style', error)
	}
}

/** Takes every bubble off the screen and leaves the rows as Discord drew them. */
export function clearStyle(): void {
	const call = bridge()
	if (!call) return
	try {
		call(CLEAR, [])
	} catch (error) {
		noteError('native clear', error)
	}
}
