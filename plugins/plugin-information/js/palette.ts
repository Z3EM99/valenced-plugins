/**
 * Colours for everything this plugin draws itself.
 *
 * The four themes are Settings Layout's, with the same colours, so the two
 * plugins look like one app.
 */

export type ThemeName = 'light' | 'ash' | 'dark' | 'onyx'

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
	value: ThemeName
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

export function paletteFor(theme: ThemeName | undefined): Palette {
	return named[theme ?? 'dark'] ?? dark
}
