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

/** One line of Discord's own screen, as he wants it: his words, his colour, his
 *  size, his fade. The key is the words Discord draws, so a line is found by what
 *  it says rather than by where it sits in the tree. */
export interface ScreenText {
	text: string
	colour: string
	size: number
	opacity: number
}

/** A button on one of those screens: its fill, its label, its corners and height. */
export interface ScreenButton {
	fill: string
	colour: string
	radius: number
	height: number
}

/** How one of Discord's own sign-in screens looks behind the form. */
export interface ScreenLook {
	/** The theme this screen wears, on its own: the welcome screen keeps its own. */
	theme: string
	/** His words for the lines on the screen, keyed by Discord's own words. */
	words: Record<string, ScreenText>
	/** The buttons on the screen, keyed the same way. */
	buttons: Record<string, ScreenButton>
	/** A picture behind this screen. Empty means the welcome screen's picture. */
	photo: string
	photoOpacity: number
	photoBlur: number
	/** A wash over the backdrop, so the form sits on the colour he wants. */
	tint: string
	tintOpacity: number
	/** This screen's own background colour: the backdrop when there is no
	 *  picture, and a wash over the picture when there is one. */
	bg: string
	bgOpacity: number
	/** How strongly that colour lies over the backdrop. */
	bgStrength: number
	/** Pieces of his own on this screen. Discord's own lines are not in here. */
	layout: Layout
}

/** The lines and buttons of each of Discord's two screens, as it draws them. */
export const LOGIN_LINES = [
	'Welcome back!',
	"We're so excited to see you again!",
	'Email or Phone Number',
	'Password',
	'Forgot your password?',
	'Use a password manager?',
	'or',
	'Log In',
	'Log in with Passkey',
]

/**
 * Discord's register screen, in its two shapes. The wording is what Discord
 * draws; a line he can see that is not listed can still be edited by typing its
 * words in the editor, because a line is found by the words on it.
 */
/** The Phone / Email switch on both register shapes, as one line of its own. */
export const SEGMENTS = 'Phone|Email'

export const REGISTER_EMAIL_LINES = [
	'Create an account',
	'Enter phone or email',
	SEGMENTS,
	'Phone',
	'Email',
	'Next',
]

export const REGISTER_PHONE_LINES = [
	'Create an account',
	'Enter phone or email',
	SEGMENTS,
	'Phone',
	'Phone Number',
	'Next',
]

/** Kept for a screen that predates the two register shapes. */
export const REGISTER_LINES = REGISTER_PHONE_LINES

export const DefaultScreenLook: ScreenLook = {
	theme: '',
	words: {},
	buttons: {},
	photo: '',
	photoOpacity: 60,
	photoBlur: 0,
	tint: '',
	tintOpacity: 0,
	bg: '',
	bgOpacity: 100,
	bgStrength: 100,
	layout: {},
}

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
	/** The welcome screen's own background colour, over its picture. */
	bg: string
	bgStrength: number
	/** A picture behind the logo, clipped to the logo's box. Empty means none. */
	logoBackground: string
	photoOpacity: number
	/** Blur radius for the photo, 0 to 40. */
	photoBlur: number
	layout: Layout
	/** Discord's own screens, each with its own backdrop and its own pieces. */
	screens: { login: ScreenLook; registerEmail: ScreenLook; registerPhone: ScreenLook }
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
	bg: '',
	bgStrength: 100,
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
	screens: { login: { ...DefaultScreenLook }, registerEmail: { ...DefaultScreenLook }, registerPhone: { ...DefaultScreenLook } },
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
	const screens = (saved?.screens ?? {}) as any
	// A screen's own pieces are read the same way the main page's are, so a piece
	// saved before kinds existed still knows what it is.
	const screenLayout = (raw: any): Layout => {
		const out: Layout = {}
		for (const key of Object.keys(raw ?? {})) {
			if (!raw[key] || typeof raw[key] !== 'object') continue
			const kind = kindOf(key, raw[key])
			out[key] = { ...widget(kind), ...raw[key], kind }
		}
		return out
	}
	// A screen saved before the register split is the one both shapes start from,
	// so a backdrop he set on it is not lost.
	const older = screens.register ?? {}
	// Each screen keeps its own backdrop, its own colour and its own pieces. The
	// one shared register look that older builds saved is used only to seed a
	// register screen that has never been saved itself, so clearing a picture on
	// one screen can never pull another's back.
	// Each screen gets its own lines and its own buttons: two screens that fell
	// back to the same saved look used to share one object, so changing a field
	// on one changed the other with it, size and all.
	const ownLines = (raw: any) => {
		const out: any = {}
		for (const [key, entry] of Object.entries(raw?.words ?? {})) {
			const one: any = { ...(entry as any) }
			if (one.box) one.box = { ...one.box }
			out[key] = one
		}
		return out
	}
	const ownButtons = (raw: any) => {
		const out: any = {}
		for (const [key, entry] of Object.entries(raw?.buttons ?? {})) out[key] = { ...(entry as any) }
		return out
	}
	merged.screens = {
		login: { ...DefaultScreenLook, ...(screens.login ?? {}), words: ownLines(screens.login), buttons: ownButtons(screens.login), layout: screenLayout(screens.login?.layout) },
		registerEmail: {
			...DefaultScreenLook,
			...(screens.registerEmail ?? older),
			words: ownLines(screens.registerEmail ?? older),
			buttons: ownButtons(screens.registerEmail ?? older),
			layout: screenLayout((screens.registerEmail ?? older).layout),
		},
		registerPhone: {
			...DefaultScreenLook,
			...(screens.registerPhone ?? older),
			words: ownLines(screens.registerPhone ?? older),
			buttons: ownButtons(screens.registerPhone ?? older),
			layout: screenLayout((screens.registerPhone ?? older).layout),
		},
	}
	return merged
}
