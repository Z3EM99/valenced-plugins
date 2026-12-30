/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The style the jar reads, built from the settings as plain data: no React, no
 * runtime, so the harness checks the exact JSON that reaches Android.
 *
 * The jar takes one colour for every bubble, the gradient stops when the style has
 * them, a corner radius in dp, a stroke with its own colour and width, a padding
 * with its own vertical, and the two transparency percentages. The bubble hugs the
 * text using the view's own line rects, so the padding is what gives the text room
 * inside it; the jar falls back to 8 dp when it is sent 0 or left out.
 *
 * The one thing it says about a message's text is the pair of colours a gradient runs
 * between, and only when he has set both: with no pair the key is null and the text keeps
 * whatever colour it has today, so his own Custom Text Color plugin is not disturbed.
 */

import { firstStop, gradientStops, presetById } from './presets.ts'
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

/** The colour a fresh install paints, and what a style that is gone falls back to. */
const DEFAULT_COLOUR = '#2B7FFF'

/**
 * The colour a style paints, whether or not a style is picked.
 *
 * Three cases, in order. A style this build has: its first colour. A style it does not
 * have any more - the sixteen country styles were removed at his request - is not a
 * style at all, and its id stays in storage, so the bubble takes the default rather
 * than a colour from a style the screen cannot show; an install that had Egypt picked
 * comes up on the default instead of an empty pill. And no style at all is his own
 * colour, with the approved default when even that is unreadable.
 */
export function bubbleColourOf(current: Settings): string {
	const preset = presetById(current.preset)
	if (preset) return colourOf(firstStop(preset), DEFAULT_COLOUR)

	if (typeof current.preset === 'string' && current.preset.length > 0) return DEFAULT_COLOUR

	return colourOf(current.colour, DEFAULT_COLOUR)
}

/**
 * The two colours he picked by hand, as the stops the jar paints, or null for one
 * colour.
 *
 * The jar already draws a gradient from a list of stops: that is what a preset with
 * two colours sends. So his own two colours are the same thing, in his order, and the
 * jar needs nothing new. A picked style keeps its own stops - touching either end
 * clears the style - and an unreadable or equal second colour is one flat colour.
 */
/**
 * Whether the text gradient is on.
 *
 * A storage from before the switch has no answer of its own, and a pair that is already
 * set is a gradient that was on: it stays on rather than going off under him when the
 * build changes.
 */
export function gradientOn(current: Settings): boolean {
	if (typeof current.textOn === 'boolean') return current.textOn
	const from = colourOf(current.textFrom ?? '', '')
	const to = colourOf(current.textTo ?? '', '')
	return Boolean(from && to)
}

/**
 * The pair of colours the message text runs between, or null for none.
 *
 * A pair or nothing: one end on its own is not a gradient and is not sent, and the
 * switch being off sends nothing while the pair stays stored. Both are lowercase with
 * the leading hash, which is the shape the jar reads.
 */
export function textGradientOf(current: Settings): { from: string; to: string } | null {
	if (!gradientOn(current)) return null
	const from = colourOf(current.textFrom ?? '', '')
	const to = colourOf(current.textTo ?? '', '')
	if (!from || !to) return null
	return { from: from.toLowerCase(), to: to.toLowerCase() }
}

export function customStops(current: Settings): string[] | null {
	// A picked style keeps its own stops. The screen takes the style off when he touches
	// either end, so the two cannot both be in force, and this is what settles it if an
	// old storage ever holds both.
	if (presetById(current.preset)) return null
	const second = String(current.colourB ?? '').trim().toUpperCase()
	if (!/^#[0-9A-F]{6}$/.test(second)) return null
	const first = bubbleColourOf(current)
	return second === first ? null : [first, second]
}

/**
 * The style the jar reads, built from the settings.
 *
 * Every field, every time: a key left out is a key the jar can read as stale. The
 * two colour keys carry the same value on purpose - one colour for every bubble -
 * so nothing downstream has to decide which message is his.
 */
export function nativeStyle(current: Settings, initial = false): string {
	const width = dp(current.borderWidth, 8)
	const radius = dp(current.radius, 34)
	const padding = dp(current.padding, 24) || DEFAULT_PADDING
	const colour = bubbleColourOf(current)
	const preset = presetById(current.preset)
	// His own two colours win over a style's stops: touching an end takes the style off,
	// so the two cannot both be in force, and this is the one place that decides.
	const stops = customStops(current) ?? gradientStops(preset)

	return JSON.stringify({
		// Always on. The switch that could turn it off is gone from the screen, and a
		// storage from a build that had one is ignored: the jar is told yes every time.
		enabled: true,
		// True only on the push that comes from start. The jar lets the rows on
		// screen pick the style up at their next bind instead of repainting them,
		// so a row is never re-laid out under the text he is reading. A push from
		// a setting he changed carries false, because then the rows must change.
		initial,
		color: colour,
		mineColor: colour,
		// The gradient stops of the style he picked, in order, or empty arrays for a
		// solid style: the jar reads both and must never see a stale gradient.
		mineGradient: stops,
		othersGradient: [...stops],
		// The drawn style, by the id the jar draws it under, and the colour of its shape.
		// The jar paints by style id, so this is the id and not the shape kind: it is what
		// decides which of the sixteen drawings goes on the pill.
		// The id the jar draws under. A drawn style and a flag both go by id: the jar
		// paints its own shapes for one and the flag for the other, so both are named.
		pattern: preset?.pattern ? preset.id : '',
		patternColor: preset?.pattern ? colourOf(preset.accent ?? '#FFFFFF', '#FFFFFF') : '#FFFFFF',
		radius,
		strokeColor: width > 0 ? colourOf(current.borderColour, '#FFFFFF') : '#00000000',
		strokeWidth: width,
		padding,
		paddingY: paddingYDp(current.padding),
		// The two transparency sliders, as the percentages the settings hold: 0 is
		// solid, 100 is invisible.
		fill: dp(current.fill, 100),
		border: dp(current.border, 100),
		// A picture for the pill, drawn clipped to it; an empty string means the colour.
		// A link that cannot load falls back to the colour on the phone, so a broken
		// link can never leave a message with no bubble at all.
		imageUrl: typeof current.imageUrl === 'string' ? current.imageUrl.trim() : '',
		// The country flag he picked, as its code, or empty for none: the jar paints that
		// flag behind the message instead of the style.
		flag: typeof current.flag === 'string' ? current.flag.toLowerCase() : '',
		// The jar takes these two and this build offers no control for either, so they
		// are sent at their off values every time rather than left out to be guessed.
		roleColors: false,
		maxWidth: 0,
		// Which side of the row each bubble sits on, chosen separately: "right" or
		// "left", never a combination the screen cannot show.
		alignMine: current.alignMine === 'left' ? 'left' : 'right',
		alignOthers: current.alignOthers === 'right' ? 'right' : 'left',
		// Which chats get a bubble at all: dms, servers, or both.
		chats: current.chats === 'dms' || current.chats === 'servers' ? current.chats : 'both',
		// What else gets a bubble. Text always does; these two are his switches, both
		// off until he turns them on. The jar is what decides whether it can dress a
		// row with no text in it, so these are facts it reads, not promises this half
		// makes: a jar that cannot dress one ignores the key and leaves the row bare.
		mediaImages: current.mediaImages === true,
		mediaStickers: current.mediaStickers === true,
		textGradient: textGradientOf(current),
		// The message text, as the pair of colours it runs between, or null for none.
		// Nothing here touches the text colour until he sets both ends, so his own
		// Custom Text Color plugin keeps that field to itself.
	})
}
