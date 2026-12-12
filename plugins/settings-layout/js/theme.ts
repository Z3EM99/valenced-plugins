/**
 * Colours for everything the plugin draws itself.
 *
 * Four themes, the app's own, with the colours Discord's theme token table
 * gives each one (BACKGROUND_BASE_LOW, TEXT_DEFAULT and friends), so the plugin
 * page matches the app rather than approximating it. Dark is the default.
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

export interface ThemeChoice {
	value: string
	label: string
	preview: Palette
}

export function themeChoices(): ThemeChoice[] {
	return [
		{ value: 'light', label: 'Light', preview: light },
		{ value: 'ash', label: 'Ash', preview: ash },
		{ value: 'dark', label: 'Dark', preview: dark },
		{ value: 'onyx', label: 'Onyx', preview: onyx },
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
		// A fresh install follows the app; without a choice, Dark is the default.
		if (!choice || choice === 'auto') return fromAppearance()

		// Saved by older builds, when the list used the token set's own names.
		if (choice === 'midnight' || choice === 'auto') return named.dark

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
