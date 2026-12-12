/**
 * The plugin draws in a fixed dark palette for now. Reading Discord's tokens
 * for this was honest but did not match a customised theme, so a manual picker
 * is coming instead.
 */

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

export const palette: Palette = {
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
