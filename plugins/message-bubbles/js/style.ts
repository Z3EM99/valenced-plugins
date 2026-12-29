/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The style the jar reads, built from the settings as plain data: no React, no
 * runtime, so the harness checks the exact JSON that reaches Android.
 *
 * The jar takes a fill colour, a corner radius in dp, a stroke with its own colour
 * and width, and a padding. Padding stays 0: the chat list measures its rows
 * natively, and a padding would push the text out of the row it was measured in.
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

export function nativeStyle(current: Settings): string {
	const width = dp(current.borderWidth, 8)
	const radius = dp(current.radius, 34)

	return JSON.stringify({
		enabled: current.bubbleOn !== false,
		color: colourOf(current.bubbleColour, '#7C5CFF'),
		radius,
		strokeColor: width > 0 ? colourOf(current.borderColour, '#FFFFFF') : '#00000000',
		strokeWidth: width,
		padding: 0,
	})
}
