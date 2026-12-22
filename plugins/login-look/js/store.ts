/**
 * Everything the plugin remembers, and the values it starts from.
 *
 * Two kinds of thing live here. The look is paint: a theme, its strength and
 * its colours. The layout is where each piece sits and what it says, kept apart
 * from the look so switching theme never moves anything the user placed.
 *
 * A layout is one piece model with a kind, not five special cases: the logo,
 * the two lines of text and the two buttons are pieces like any other, and a
 * piece he adds from the editor is the same shape as those five. Every piece
 * carries the same fields, so the screen can draw any of them the same way.
 */

export type Kind = 'logo' | 'heading' | 'subtitle' | 'button' | 'text' | 'image'

export const KINDS: Kind[] = ['logo', 'heading', 'subtitle', 'button', 'text', 'image']

export interface Item {
	/** What this piece is. The screen draws by kind, never by name. */
	kind: Kind
	/** For a button: which of Discord's own screens it opens. */
	action?: 'register' | 'login'
	/** Centre of the piece, as a fraction of the screen. */
	x: number
	y: number
	/** Width as a fraction of the screen, for the text, the pictures and the buttons. */
	w: number
	/** Text size in dp, or the logo's or picture's edge in dp. */
	size: number
	text?: string
	colour?: string
	font?: string
	letter?: number
	/** 0 to 1. */
	opacity?: number
	/** Background colour, or 'none'. */
	bg?: string
	/** A button's finish: 'solid' (his own colour), gold, silver, glass or neon. */
	material?: string
	/** A button's finish: 'solid' (his own colour), gold, silver, glass or neon. */
	material?: string
	/** A picture for this piece, by link. */
	image?: string
	/** A box he shapes himself: its height in dp, its corners, its fill and its
	 *  border. The five built-ins keep their theme styling; a widget he adds is
	 *  a box with these on it. */
	h?: number
	/** The logo's shape. Unset means the plain square it has always been. */
	shape?: string
	radius?: number
	/** Border colour. Empty means no border. */
	border?: string
	/** Border width in dp. */
	borderWidth?: number
	visible: boolean
}

/** Pieces are kept by name, and the name is the piece's identity. The five the
 *  plugin starts with come first; anything he adds follows in the order he
 *  added it, because a plain object keeps its keys in insertion order. */
export type Layout = Record<string, Item>

export type Piece = string

/** The five the plugin starts with. These can be hidden but not deleted: the
 *  sign-in screen would not be a sign-in screen without them. */
export const BUILTIN: Piece[] = ['logo', 'heading', 'subtitle', 'register', 'login']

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
	/** A picture behind the logo, clipped to the logo's box. Empty means none. */
	logoBackground: string
	photoOpacity: number
	/** Blur radius for the photo, 0 to 40. */
	photoBlur: number
	layout: Layout
}

const item = (kind: Kind, x: number, y: number, w: number, size: number, extra: Partial<Item> = {}): Item => ({
	kind,
	x,
	y,
	w,
	size,
	visible: true,
	...extra,
})

export const DefaultLayout: Layout = {
	logo: item('logo', 0.5, 0.395, 0.24, 96),
	heading: item('heading', 0.5, 0.487, 0.86, 22, {
		text: 'WELCOME TO DISCORD',
		font: 'sans-serif-condensed',
		letter: 1.4,
	}),
	subtitle: item('subtitle', 0.5, 0.556, 0.86, 14, {
		text: 'Hang out, play games, or just talk.\nTap below to get started!',
		font: 'serif',
		letter: 0,
	}),
	register: item('button', 0.5, 0.855, 0.82, 16, { action: 'register', text: 'Register', radius: 14, opacity: 1 }),
	login: item('button', 0.5, 0.924, 0.82, 16, { action: 'login', text: 'Log In', radius: 14, opacity: 1 }),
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
	logoBackground: '',
	photoOpacity: 55,
	photoBlur: 0,
	layout: DefaultLayout,
}

/** Every piece in the order it is drawn and listed. */
export function pieces(layout: Layout): Piece[] {
	return Object.keys(layout ?? {})
}

/** A piece he added, rather than one the plugin shipped with. */
export function isWidget(key: Piece): boolean {
	return !BUILTIN.includes(key)
}

export function isTextKind(kind: Kind): boolean {
	return kind === 'heading' || kind === 'subtitle' || kind === 'text' || kind === 'button'
}

/** A kind from a piece that predates kinds: his saved layout, and every layout
 *  the plugin wrote before it learned to hold more than five pieces. */
function kindOf(key: Piece, saved: any): Kind {
	if (saved?.kind && KINDS.includes(saved.kind)) return saved.kind
	if (key === 'logo') return 'logo'
	if (key === 'heading') return 'heading'
	if (key === 'subtitle') return 'subtitle'
	if (key === 'register' || key === 'login') return 'button'
	return saved?.image && !saved?.text ? 'image' : 'text'
}

/** A piece he adds starts as a box in the middle of the screen, ready to be
 *  moved and shaped. Its kind decides whether it draws words or a picture. */
export function widget(kind: Kind = 'text'): Item {
	const box = { x: 0.5, y: 0.66, visible: true, radius: 12, bg: '', border: '', borderWidth: 0 }
	if (kind === 'image') return { ...box, kind: 'image', w: 0.4, h: 140, size: 140, image: '' }
	return {
		...box,
		kind: 'text',
		w: 0.6,
		h: 48,
		size: 16,
		text: 'Your text',
		font: 'serif',
		letter: 0,
	}
}

/** Add one piece and hand back its name, so the editor can select it. */
export function addWidget(layout: Layout, kind: Kind = 'text'): { layout: Layout; key: Piece } {
	let n = 1
	while (layout[`w${n}`]) n++
	const key = `w${n}`
	return { layout: { ...layout, [key]: widget(kind) }, key }
}

/** Delete a piece he added. The five the plugin starts with are hidden, not deleted. */
export function removePiece(layout: Layout, key: Piece): Layout {
	if (!isWidget(key) || !layout[key]) return layout
	const next = { ...layout }
	delete next[key]
	return next
}

/** Read the saved settings, filling anything a newer build added. */
export function readSettings(saved: any): Settings {
	const merged: Settings = { ...DefaultSettings, ...(saved ?? {}) }
	const layout: Layout = {}
	for (const key of BUILTIN) {
		layout[key] = { ...DefaultLayout[key], ...(saved?.layout?.[key] ?? {}), kind: kindOf(key, { ...DefaultLayout[key], ...(saved?.layout?.[key] ?? {}) }) }
	}
	// Whatever else he added stays, in the order he added it.
	for (const key of Object.keys(saved?.layout ?? {})) {
		if (layout[key]) continue
		const raw = saved.layout[key]
		if (!raw || typeof raw !== 'object') continue
		const kind = kindOf(key, raw)
		layout[key] = { ...widget(kind), ...raw, kind }
	}
	merged.layout = layout
	return merged
}
