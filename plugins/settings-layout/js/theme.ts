/**
 * Colours for everything the plugin draws itself.
 *
 * The named themes are the app's own four, with the colours Discord's theme
 * token table gives each one (BACKGROUND_BASE_LOW, TEXT_DEFAULT and friends),
 * so the plugin page matches the app rather than approximating it. The gradient
 * themes are the background presets Appearance lists, in the app's order, each
 * carrying the preset's own colours.
 *
 * "Match Appearance" reads the running app's tokens instead, so it follows
 * whatever theme is set.
 */

import { Tokens } from '@valenced/discord/common/tokens'

export type ThemeName = 'auto' | 'light' | 'ash' | 'dark' | 'onyx'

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
}

const light: Palette = {
	bg: '#fbfbfb',
	card: '#ffffff',
	header: '#ffffff',
	line: '#e2e2e4',
	text: '#2e2e34',
	muted: '#6c6d76',
	dim: '#595a63',
	blue: '#525fe0',
	red: '#b92733',
	green: '#01713a',
}

const ash: Palette = {
	bg: '#36373e',
	card: '#393a41',
	header: '#3f4048',
	line: '#44454c',
	text: '#f3f3f4',
	muted: '#abacb2',
	dim: '#c5c6ca',
	blue: '#94a8ff',
	red: '#ffa09b',
	green: '#7ecb94',
}

const dark: Palette = {
	bg: '#202024',
	card: '#242429',
	header: '#2c2d32',
	line: '#323237',
	text: '#efeff1',
	muted: '#96979e',
	dim: '#abacb2',
	blue: '#798df9',
	red: '#f87e7a',
	green: '#5eb479',
}

const onyx: Palette = {
	bg: '#000000',
	card: '#0a0a0c',
	header: '#17181b',
	line: '#262629',
	text: '#d4d5d8',
	muted: '#81828a',
	dim: '#96979e',
	blue: '#6374f4',
	red: '#eb5f5e',
	green: '#41a063',
}

const named: Record<string, Palette> = { light, ash, dark, onyx }

/** One of the app's background presets, with the colours it actually uses. */
export interface GradientTheme {
	id: string
	label: string
	base: 'light' | 'dark'
	strips: string[]
}

/** Appearance's preset row, in the app's own order. */
export const gradientThemes: GradientTheme[] = [
	{ id: 'blurple_twilight', label: 'Blurple Twilight', base: 'dark', strips: ['#2c3fe7', '#261d83'] },
	{ id: 'sunset', label: 'Sunset', base: 'dark', strips: ['#48288c', '#db7f4b'] },
	{ id: 'chroma_glow', label: 'Chroma Glow', base: 'dark', strips: ['#0eb5bf', '#4c0ce0', '#a308a7', '#9a53ff', '#218be0'] },
	{ id: 'forest', label: 'Forest', base: 'dark', strips: ['#142215', '#2d4d39', '#454c32', '#5a7c58', '#a98e4b'] },
	{ id: 'crimson_moon', label: 'Crimson Moon', base: 'dark', strips: ['#950909', '#000000'] },
	{ id: 'midnight_blurple', label: 'Midnight Blurple', base: 'dark', strips: ['#5348ca', '#140730'] },
	{ id: 'mars', label: 'Mars', base: 'dark', strips: ['#895240', '#8f4343'] },
	{ id: 'dusk', label: 'Dusk', base: 'dark', strips: ['#665069', '#91a3d1'] },
	{ id: 'under_the_sea', label: 'Under The Sea', base: 'dark', strips: ['#647962', '#588575', '#6a8482'] },
	{ id: 'retro_storm', label: 'Retro Storm', base: 'dark', strips: ['#3a7ca1', '#58579a', '#58579a', '#3a7ca1'] },
	{ id: 'neon_nights', label: 'Neon Nights', base: 'dark', strips: ['#01a89e', '#7d60ba', '#b43898'] },
	{ id: 'strawberry_lemonade', label: 'Strawberry Lemonade', base: 'dark', strips: ['#af1a6c', '#c26b20', '#e7a525'] },
	{ id: 'aurora', label: 'Aurora', base: 'dark', strips: ['#062053', '#191fbb', '#13929a', '#218573', '#051a81'] },
	{ id: 'sepia', label: 'Sepia', base: 'dark', strips: ['#857664', '#5b4421'] },
	{ id: 'mint_apple', label: 'Mint Apple', base: 'light', strips: ['#56b69f', '#63bc61', '#9eca67'] },
	{ id: 'citrus_sherbert', label: 'Citrus Sherbert', base: 'light', strips: ['#f3b336', '#ee8558'] },
	{ id: 'retro_raincloud', label: 'Retro Raincloud', base: 'light', strips: ['#3a7ca1', '#7f7eb9', '#7f7eb9', '#3a7ca1'] },
	{ id: 'hanami', label: 'Hanami', base: 'light', strips: ['#efaab3', '#efd696', '#a6daa2'] },
	{ id: 'sunrise', label: 'Sunrise', base: 'light', strips: ['#9f4175', '#c49064', '#a6953d'] },
	{ id: 'cotton_candy', label: 'Cotton Candy', base: 'light', strips: ['#f4abb8', '#b1c2fc'] },
	{ id: 'lofi_vibes', label: 'Lofi Vibes', base: 'light', strips: ['#a4c0f7', '#a9e4e8', '#b0e2b8', '#cfdfa2'] },
	{ id: 'desert_khaki', label: 'Desert Khaki', base: 'light', strips: ['#e7dbd0', '#dfd0b2', '#e0d6a3'] },
	{ id: 'easter_egg', label: 'Easter Egg', base: 'light', strips: ['#7289da', '#4e5d94'] },
]

export interface ThemeChoice {
	value: string
	label: string
	preview: Palette
	strips?: string[]
}

export function themeChoices(): ThemeChoice[] {
	const fixed: ThemeChoice[] = [
		{ value: 'auto', label: 'Match Appearance', preview: fromAppearance() },
		{ value: 'light', label: 'Light', preview: light },
		{ value: 'ash', label: 'Ash', preview: ash },
		{ value: 'dark', label: 'Dark', preview: dark },
		{ value: 'onyx', label: 'Onyx', preview: onyx },
	]

	return [
		...fixed,
		...gradientThemes.map(theme => ({
			value: `gradient:${theme.id}`,
			label: theme.label,
			preview: paletteFor(`gradient:${theme.id}`),
			strips: theme.strips,
		})),
	]
}

function channel(hex: string, index: number): number {
	return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)
}

function hex(values: number[]): string {
	return (
		'#' +
		values
			.map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
			.join('')
	)
}

/** Pulls one colour towards another. */
function mix(from: string, to: string, amount: number): string {
	return hex([0, 1, 2].map(index => channel(from, index) * (1 - amount) + channel(to, index) * amount))
}

/** The palette for a preset: its middle colour, on its own light or dark text. */
function fromGradient(theme: GradientTheme): Palette {
	const base = theme.base === 'light' ? light : dark
	const strips = theme.strips.length > 0 ? theme.strips : [base.bg]
	const bg = strips[Math.floor((strips.length - 1) / 2)]
	const toward = theme.base === 'light' ? '#ffffff' : '#000000'

	return {
		bg,
		card: mix(bg, toward, theme.base === 'light' ? 0.16 : 0.22),
		header: mix(bg, toward, theme.base === 'light' ? 0.26 : 0.3),
		line: mix(bg, base.text, 0.16),
		text: base.text,
		muted: base.muted,
		dim: base.dim,
		blue: base.blue,
		red: base.red,
		green: base.green,
	}
}

/** Rough perceived lightness of a hex colour, 0 dark to 1 light. */
function lightness(hexColor: string): number | null {
	const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hexColor.trim())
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

function tokenColors(): Record<string, unknown> {
	try {
		return ((Tokens as { default?: { colors?: Record<string, unknown> } })
			?.default?.colors ?? {}) as Record<string, unknown>
	} catch {
		return {}
	}
}

/** The first of these tokens this build actually has. */
function pick(names: string[], otherwise: string): string {
	const set = tokenColors()
	for (const name of names) {
		const value = set[name]
		if (typeof value === 'string' && value.length > 0) return value
	}
	return otherwise
}

/** Reads a palette out of one of the app's own theme token sets. */
function fromTokens(colors: Record<string, unknown>, base: Palette): Palette {
	const at = (names: string[], otherwise: string) => {
		for (const name of names) {
			const value = colors[name]
			if (typeof value === 'string' && value.length > 0) return value
		}
		return otherwise
	}

	return {
		bg: at(['BACKGROUND_BASE_LOWEST'], base.bg),
		card: at(['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT'], base.card),
		header: at(['BACKGROUND_BASE_DEFAULT', 'BACKGROUND_BASE_HIGHER'], base.header),
		line: at(['BORDER_SUBTLE', 'BORDER_DEFAULT'], base.line),
		text: at(['TEXT_DEFAULT', 'TEXT_STRONG'], base.text),
		muted: at(['TEXT_MUTED', 'TEXT_SECONDARY'], base.muted),
		dim: at(['TEXT_SUBTLE', 'TEXT_MUTED'], base.dim),
		blue: at(['TEXT_BRAND'], base.blue),
		red: at(['TEXT_FEEDBACK_CRITICAL'], base.red),
		green: at(['TEXT_FEEDBACK_POSITIVE'], base.green),
	}
}

/** What the app is running now, as far as its tokens tell us. */
function fromAppearance(): Palette {
	const known = pick(['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT'], '')
	const l = known ? lightness(known) : null
	const base = l !== null && l > 0.55 ? light : dark

	return fromTokens(tokenColors(), base)
}

/** The palette for a stored choice. Never throws. */
export function paletteFor(choice?: string): Palette {
	try {
		if (!choice || choice === 'auto') return fromAppearance()

		// Saved by 1.2.x, when the list used the token set's own names.
		if (choice === 'midnight') return named.dark

		if (choice.startsWith('gradient:')) {
			const found = gradientThemes.find(theme => `gradient:${theme.id}` === choice)
			if (found) return fromGradient(found)
		}

		return named[choice] ?? named.dark
	} catch {
		return named.dark
	}
}

/** Cheap key so a style sheet is only rebuilt when the colours change. */
export const paletteKey = (C: Palette): string =>
	[C.bg, C.card, C.header, C.line, C.text, C.muted, C.dim, C.blue, C.red, C.green].join(
		'|',
	)
