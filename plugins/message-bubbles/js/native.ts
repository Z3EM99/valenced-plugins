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
 * There is no signed-in user here any more. One colour for every bubble means the
 * jar never has to work out which message is his, so the plugin no longer looks for
 * an id, and no longer re-sends the style five seconds in when the client finally
 * knows who is signed in: that re-send was the moment his rows went wrong.
 */

import { log, noteError, once } from './log'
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

/**
 * One line with the style that went to the jar.
 *
 * Short on purpose: the colour, whether the style is a gradient, and the shape of
 * the pill. It is the line that tells a log why the phone looks the way it does.
 */
export function logStyle(current: Settings): void {
	try {
		const style = JSON.parse(nativeStyle(current))
		const gradient = style.mineGradient.length > 0 ? ` gradient ${style.mineGradient.join(' to ')}` : ''
		log(
			`bubble: colour ${style.color}${gradient}, radius ${style.radius}, padding ${style.padding} x ${style.paddingY}`,
		)
	} catch (error) {
		noteError('style line', error)
	}
}

/**
 * Sends the current settings to the jar, or clears the bubble when it is off.
 *
 * `initial` is true for the one push at start and false for every push from a
 * setting he changed, and it is always in the JSON: the jar reads it to decide
 * whether rows on screen may keep their layout and pick the style up at their
 * next bind.
 */
export function pushStyle(current: Settings, initial = false): void {
	const call = bridge()
	if (!call) {
		once('no bridge', 'no native bridge in this client, so no bubble was sent')
		return
	}

	try {
		if (current.bubbleOn === false) call(CLEAR, [])
		else call(SET_STYLE, [nativeStyle(current, initial)])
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
