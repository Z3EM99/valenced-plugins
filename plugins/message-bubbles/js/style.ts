/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The style the jar reads, built from the settings as plain data: no React, no
 * runtime, so the harness checks the exact JSON that reaches Android.
 *
 * The jar takes a fill colour, a corner radius in dp, a stroke with its own colour
 * and width, and a padding. The bubble hugs the text using the view's own line
 * rects, so the padding is what gives the text room inside it; the jar falls back
 * to 8dp when it is sent 0 or left out, and 8dp is what this sends unless the
 * setting says otherwise.
 */

import type { Settings } from './store'

/** A colour the jar accepts: #RRGGBB, or the fallback when it is not one. */
export function colourOf(value: string, fallback: string): string {
	const hex = String(value ?? '').trim().toUpperCase()
	return /^#[0-9A-F]{6}$/.test(hex) ? hex : fallback
}

/** A whole number of dp, kept inside the range the settings screen offers. */
function dp(value: any, max: number): number {
	const number = Math.round(Number(value) || 0)
	return Math.max(0, Math.min(max, number))
}

/** The jar's own default, used when the setting is missing or unreadable. */
const DEFAULT_PADDING = 8

export function nativeStyle(current: Settings): string {
	const width = dp(current.borderWidth, 8)
	const radius = dp(current.radius, 34)
	const padding = dp(current.padding, 24) || DEFAULT_PADDING

	return JSON.stringify({
		enabled: current.bubbleOn !== false,
		// `color` is everyone else's bubble, `mineColor` is his own. A jar that does
		// not read mineColor yet ignores it and draws every bubble in `color`.
		color: colourOf(current.others, '#2B7FFF'),
		mineColor: colourOf(current.mine, '#7C5CFF'),
		radius,
		strokeColor: width > 0 ? colourOf(current.borderColour, '#FFFFFF') : '#00000000',
		strokeWidth: width,
		padding,
	})
}
