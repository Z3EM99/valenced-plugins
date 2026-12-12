/**
 * The plugin draws in whatever theme Discord is already running.
 *
 * The colours come from Discord's own design tokens, read fresh on every
 * render, so Onyx, Dark, Midnight or Light all look like themselves. If a
 * token is missing on this build, the fallback palette is picked by looking at
 * how light the background token came out, so a light theme never gets a black
 * card.
 */

import { Tokens } from '@valenced/discord/common/tokens'

export interface Palette {
	bg: string
	card: string
	header: string
	line: string
	text: string
	muted: string
	dim: string
	blue: string
	red: string
	green: string
	/** A row lifted off the list, in the guide animation. */
	lift: string
}

/** Near-black, for dark themes. */
const dark: Palette = {
	bg: '#0A0A0B',
	card: '#111114',
	header: '#17171B',
	line: '#26262C',
	text: '#F5F5F7',
	muted: '#A8A8B3',
	dim: '#6E6E78',
	blue: '#5865F2',
	red: '#ED4245',
	green: '#23A55A',
	lift: '#202028',
}

const light: Palette = {
	bg: '#FFFFFF',
	card: '#F6F6F8',
	header: '#EDEDF1',
	line: '#E0E0E6',
	text: '#111114',
	muted: '#4E5058',
	dim: '#80848E',
	blue: '#5865F2',
	red: '#DA373C',
	green: '#1A7F4B',
	lift: '#FFFFFF',
}

function colors(): Record<string, unknown> {
	try {
		return ((Tokens as { default?: { colors?: Record<string, unknown> } })
			?.default?.colors ?? {}) as Record<string, unknown>
	} catch {
		return {}
	}
}

/** The first token of these names this build actually has. */
function pick(names: string[], otherwise: string): string {
	const set = colors()
	for (const name of names) {
		const value = set[name]
		if (typeof value === 'string' && value.length > 0) return value
	}
	return otherwise
}

/** Rough perceived lightness of a hex colour, 0 dark to 1 light. */
function lightness(hex: string): number | null {
	const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
	if (!match) return null

	const raw = match[1]
	const full =
		raw.length === 3
			? raw
					.split('')
					.map(char => char + char)
					.join('')
			: raw

	const r = parseInt(full.slice(0, 2), 16) / 255
	const g = parseInt(full.slice(2, 4), 16) / 255
	const b = parseInt(full.slice(4, 6), 16) / 255

	return 0.299 * r + 0.587 * g + 0.114 * b
}

/**
 * BACKGROUND_BASE_LOWER is the one surface token Valenced itself relies on, so
 * it is also the one used to tell a light theme from a dark one.
 */
function surfaceFamily(): Palette {
	const known = pick(['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT'], '')
	const l = known ? lightness(known) : null
	return l !== null && l > 0.55 ? light : dark
}

export function discordPalette(): Palette {
	const base = surfaceFamily()

	// Every surface falls back to the family picked above, so a token this build
	// does not have can never leave a black card on a white page.
	return {
		bg: pick(['BACKGROUND_BASE_LOWEST'], base.bg),
		card: pick(
			['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT', 'BACKGROUND_SECONDARY'],
			base.card,
		),
		header: pick(
			['BACKGROUND_BASE_DEFAULT', 'BACKGROUND_BASE_HIGHER', 'BACKGROUND_MODIFIER_HOVER'],
			base.header,
		),
		line: pick(['BORDER_SUBTLE', 'BORDER_DEFAULT', 'BORDER_MUTED'], base.line),
		text: pick(['TEXT_DEFAULT', 'TEXT_NORMAL', 'TEXT_STRONG'], base.text),
		muted: pick(['TEXT_MUTED', 'TEXT_SUBTLE', 'TEXT_SECONDARY'], base.muted),
		dim: pick(['TEXT_SUBTLE', 'TEXT_MUTED'], base.dim),
		blue: pick(
			['TEXT_BRAND', 'CONTROL_PRIMARY_BACKGROUND_DEFAULT', 'ACCENT_PRIMARY'],
			base.blue,
		),
		red: pick(['TEXT_FEEDBACK_CRITICAL', 'STATUS_DANGER'], base.red),
		green: pick(['TEXT_FEEDBACK_POSITIVE', 'STATUS_SUCCESS'], base.green),
		lift: pick(
			['BACKGROUND_BASE_HIGHER', 'BACKGROUND_MODIFIER_HOVER', 'BACKGROUND_BASE_DEFAULT'],
			base.lift,
		),
	}
}

/** Cheap key so a style sheet is only rebuilt when the colours change. */
export const paletteKey = (C: Palette): string =>
	[
		C.bg,
		C.card,
		C.header,
		C.line,
		C.text,
		C.muted,
		C.dim,
		C.blue,
		C.red,
		C.green,
		C.lift,
	].join('|')
