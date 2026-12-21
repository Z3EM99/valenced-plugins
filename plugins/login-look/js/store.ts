/**
 * Everything the plugin remembers, and the values it starts from.
 *
 * Two kinds of thing live here. The look is paint: a theme, its strength and
 * its colours. The layout is where each piece sits and what it says, kept apart
 * from the look so switching theme never moves anything the user placed.
 */

export interface Item {
	/** Centre of the piece, as a fraction of the screen. */
	x: number
	y: number
	/** Width as a fraction of the screen, for the text and the two buttons. */
	w: number
	/** Text size in dp, or the logo's edge in dp. */
	size: number
	text?: string
	colour?: string
	font?: string
	letter?: number
	/** 0 to 1. */
	opacity?: number
	/** Background colour, or 'none'. */
	bg?: string
	radius?: number
	visible: boolean
}

export interface Layout {
	logo: Item
	heading: Item
	subtitle: Item
	register: Item
	login: Item
}

export type Piece = keyof Layout

export interface Settings {
	/** Draw the plugin's own screen in place of Discord's. */
	standIn: boolean
	theme: string
	/** How strongly the sky reads, 0 to 100. */
	strength: number
	brightness: number
	darkness: number
	grain: number
	vignette: number
	opacity: number
	highlight: number
	border: number
	shadow: number
	/** A photo behind the sky. Empty means none. */
	photo: string
	photoOpacity: number
	/** Blur radius for the photo, 0 to 40. */
	photoBlur: number
	layout: Layout
}

const item = (x: number, y: number, w: number, size: number, extra: Partial<Item> = {}): Item => ({
	x,
	y,
	w,
	size,
	visible: true,
	...extra,
})

export const DefaultLayout: Layout = {
	logo: item(0.5, 0.395, 0.24, 96),
	heading: item(0.5, 0.487, 0.86, 22, {
		text: 'WELCOME TO DISCORD',
		font: 'sans-serif-condensed',
		letter: 1.4,
	}),
	subtitle: item(0.5, 0.556, 0.86, 14, {
		text: 'Hang out, play games, or just talk.\nTap below to get started!',
		font: 'serif',
		letter: 0,
	}),
	register: item(0.5, 0.855, 0.82, 16, { text: 'Register', radius: 14, opacity: 1 }),
	login: item(0.5, 0.924, 0.82, 16, { text: 'Log In', radius: 14, opacity: 1 }),
}

export const DefaultSettings: Settings = {
	// Off until the user puts it on the real screen on purpose.
	standIn: false,
	theme: 'graphite',
	strength: 72,
	brightness: 48,
	darkness: 55,
	grain: 30,
	vignette: 40,
	opacity: 60,
	highlight: 45,
	border: 30,
	shadow: 40,
	photo: '',
	photoOpacity: 55,
	photoBlur: 0,
	layout: DefaultLayout,
}

/** Read the saved settings, filling anything a newer build added. */
export function readSettings(saved: any): Settings {
	const merged: Settings = { ...DefaultSettings, ...(saved ?? {}) }
	merged.layout = { ...DefaultLayout, ...(saved?.layout ?? {}) }
	for (const key of Object.keys(DefaultLayout) as Piece[]) {
		merged.layout[key] = { ...DefaultLayout[key], ...(saved?.layout?.[key] ?? {}) }
	}
	return merged
}
