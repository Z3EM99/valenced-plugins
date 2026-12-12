/**
 * Colours for everything the plugin draws itself.
 *
 * "Match Appearance" reads Discord's own design tokens and picks the family by
 * how light the background token came out. The named themes are fixed palettes,
 * for when a theme plugin (Free Appearance, for one) paints a screen the tokens
 * do not describe.
 */

import { Tokens } from '@valenced/discord/common/tokens'

export type ThemeName = 'auto' | 'onyx' | 'dark' | 'midnight' | 'light'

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

const onyx: Palette = {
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
}

const dark: Palette = {
	bg: '#313338',
	card: '#2B2D31',
	header: '#232428',
	line: '#3F4147',
	text: '#F2F3F5',
	muted: '#B5BAC1',
	dim: '#949BA4',
	blue: '#5865F2',
	red: '#ED4245',
	green: '#23A55A',
}

const midnight: Palette = {
	bg: '#1E1F22',
	card: '#2B2D31',
	header: '#232428',
	line: '#3F4147',
	text: '#F2F3F5',
	muted: '#B5BAC1',
	dim: '#949BA4',
	blue: '#5865F2',
	red: '#ED4245',
	green: '#23A55A',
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
}

const named: Record<Exclude<ThemeName, 'auto'>, Palette> = {
	onyx,
	dark,
	midnight,
	light,
}

/** The themes this build of Discord carries, when it names them. */
const FALLBACK_THEMES = ['onyx', 'dark', 'midnight', 'light']

function tokenTheme(name: string): Record<string, unknown> | null {
	try {
		const value = (Tokens as Record<string, unknown>)[name] as
			| { colors?: Record<string, unknown> }
			| undefined
		const colors = value?.colors
		return colors && typeof colors === 'object' ? colors : null
	} catch {
		return null
	}
}

/** Every theme the app itself exposes, in its own order. */
export function themeNames(): string[] {
	try {
		const names = Object.keys(Tokens as Record<string, unknown>).filter(
			name => tokenTheme(name) !== null,
		)
		if (names.length > 0) return names
	} catch {}
	return FALLBACK_THEMES
}

const LABELS: Record<string, string> = {
	onyx: 'Onyx',
	dark: 'Dark',
	midnight: 'Midnight',
	darker: 'Darker',
	light: 'Light',
}

const label = (name: string) =>
	LABELS[name] ?? name.charAt(0).toUpperCase() + name.slice(1)

export interface ThemeChoice {
	value: ThemeName | string
	label: string
	preview: Palette
}

/** Match Appearance first, then every theme the app has. */
export function themeChoices(): ThemeChoice[] {
	const choices: ThemeChoice[] = [
		{ value: 'auto', label: 'Match Appearance', preview: paletteFor('auto') },
	]

	for (const name of themeNames()) {
		choices.push({
			value: name,
			label: label(name),
			preview: paletteFor(name),
		})
	}

	return choices
}

function colors(): Record<string, unknown> {
	try {
		return ((Tokens as { default?: { colors?: Record<string, unknown> } })
			?.default?.colors ?? {}) as Record<string, unknown>
	} catch {
		return {}
	}
}

/** The first of these tokens this build actually has. */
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

function fromAppearance(): Palette {
	const known = pick(['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT'], '')
	const l = known ? lightness(known) : null
	const base = l !== null && l > 0.55 ? light : onyx

	return {
		bg: pick(['BACKGROUND_BASE_LOWEST'], base.bg),
		card: pick(['BACKGROUND_BASE_LOWER', 'BACKGROUND_BASE_DEFAULT'], base.card),
		header: pick(
			['BACKGROUND_BASE_DEFAULT', 'BACKGROUND_BASE_HIGHER'],
			base.header,
		),
		line: pick(['BORDER_SUBTLE', 'BORDER_DEFAULT'], base.line),
		text: pick(['TEXT_DEFAULT', 'TEXT_STRONG'], base.text),
		muted: pick(['TEXT_MUTED', 'TEXT_SECONDARY'], base.muted),
		dim: pick(['TEXT_SUBTLE', 'TEXT_MUTED'], base.dim),
		blue: pick(['TEXT_BRAND'], base.blue),
		red: pick(['TEXT_FEEDBACK_CRITICAL'], base.red),
		green: pick(['TEXT_FEEDBACK_POSITIVE'], base.green),
	}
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

/** The palette for a stored choice. Never throws. */
export function paletteFor(choice?: string): Palette {
	try {
		if (!choice || choice === 'auto') return fromAppearance()

		if (choice in named) return named[choice as Exclude<ThemeName, 'auto'>]

		const tokens = tokenTheme(choice)
		if (tokens) {
			const known = tokens.BACKGROUND_BASE_LOWER
			const l = typeof known === 'string' ? lightness(known) : null
			return fromTokens(tokens, l !== null && l > 0.55 ? light : onyx)
		}

		return onyx
	} catch {
		return onyx
	}
}

/** Cheap key so a style sheet is only rebuilt when the colours change. */
export const paletteKey = (C: Palette): string =>
	[C.bg, C.card, C.header, C.line, C.text, C.muted, C.dim, C.blue, C.red, C.green].join(
		'|',
	)
