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

import { firstStop, gradientStops, presetById } from './presets.ts'
import type { Settings } from './store'

/** A colour the jar accepts: #RRGGBB, or the fallback when it is not one. */
export function colourOf(value: string, fallback: string): string {
	const hex = String(value ?? '').trim().toUpperCase()
	return /^#[0-9A-F]{6}$/.test(hex) ? hex : fallback
}

/** A switch, as the jar reads it: a real boolean, whatever is in storage. */
function flag(value: any): boolean {
	return value === true
}

/** A whole number of dp, kept inside the range the settings screen offers. */
function dp(value: any, max: number): number {
	const number = Math.round(Number(value) || 0)
	return Math.max(0, Math.min(max, number))
}

/** The jar's own default, used when the setting is missing or unreadable. */
const DEFAULT_PADDING = 8

/**
 * The pill's vertical padding, in dp.
 *
 * The jar keeps its own vertical padding at a fixed 5 dp unless the plugin sends
 * paddingY, so this is the one place the rule lives: the style sends it and the
 * preview draws with it, and the two cannot drift whatever the Padding slider says.
 */
export function paddingYDp(padding: any): number {
	const horizontal = dp(padding, 24) || DEFAULT_PADDING
	return Math.max(0, Math.round(horizontal * 0.6))
}

/**
 * The style the jar reads, built from the settings.
 *
 * `meId` is the signed-in user's id, resolved by the caller from the client's own
 * stores: the jar can see a message's author but not who is signed in, so "my
 * messages" is a comparison only JavaScript can supply. An empty string means the
 * jar was not told, and it draws one colour for everyone.
 */
export function nativeStyle(current: Settings, meId = ''): string {
	const width = dp(current.borderWidth, 8)
	// A style he picked owns both colours: it is what the strip says is selected, so the
	// JSON says the same thing rather than trusting whatever was saved beside it. A
	// style with a gradient sends its stops; a solid style sends none.
	const preset = presetById(current.preset)
	const stops = gradientStops(preset)
	const presetColour = firstStop(preset)
	const radius = dp(current.radius, 34)
	const padding = dp(current.padding, 24) || DEFAULT_PADDING

	// Every field, every time: a key left out is a key the jar can read as stale.
	return JSON.stringify({
		enabled: current.bubbleOn !== false,
		color: colourOf(presetColour || current.others, '#2B7FFF'),
		mineColor: colourOf(presetColour || current.mine, '#7C5CFF'),
		// The gradient stops of the style he picked, in order, or none at all. The jar
		// needs these to draw Aurora, Cyberpunk and Tide; until it does, the colours
		// above are the first stop, so nothing looks broken.
		mineGradient: stops,
		othersGradient: [...stops],
		// Role colour is not reachable on this client: the message carries a white
		// textColor and no verified store path. The keys stay, always false, because
		// the jar reads them and a missing key is a key it can read as stale.
		roleColor: false,
		avatarInside: flag(current.avatarInside),
		radius,
		strokeColor: width > 0 ? colourOf(current.borderColour, '#FFFFFF') : '#00000000',
		strokeWidth: width,
		// The two transparency sliders, sent as the percentages the settings hold:
		// 0 is solid, 100 is invisible. The jar paints the fill and the border with
		// them, so the sliders change the pill and not only the preview.
		fill: dp(current.fill, 100),
		border: dp(current.border, 100),
		padding,
		paddingY: paddingYDp(current.padding),
		textRoleColor: flag(current.textRoleColor),
		textCustomColor: flag(current.textCustomColor),
		textColor: colourOf(current.textColor, '#DBDEE1'),
		meId: typeof meId === 'string' ? meId : '',
	})
}
