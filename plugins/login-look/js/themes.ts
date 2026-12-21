/**
 * The twelve looks, and the values every new install starts with.
 *
 * A theme is only paint: a sky, a vignette, an optional hairline frame and the
 * finish of the two buttons. Where things sit is the user's, held separately so
 * switching theme never moves anything they placed.
 */

export const WELCOME_PATH = 'modules/auth/native/components/Welcome.tsx'

export const PICKER_PATHS = [
	'utils/native/FilePickerUtils.tsx',
	'utils/native/ImageUtils.tsx',
]

export const ID = 'com.z3em99.login-look'
export const VERSION = '1.0.0'

export interface Theme {
	id: string
	name: string
	/** The sky, as a CSS gradient the app's views understand. */
	sky: string
	/** Flat colour under the sky, so a phone that ignores gradients still looks right. */
	base: string
	/** Edge darkening. */
	vignette: string
	/** Hairline frame around the screen, or none. */
	frame: string | null
	/** A second, inner frame. */
	innerFrame?: string | null
	/** Corner brackets at the top. */
	brackets?: boolean
	/** A short rule under the subtitle. */
	rule?: string | null
	/** Grain overlay strength, 0 to 1. */
	grain: number
	headingColour: string
	subColour: string
	registerBackground: string
	registerColour: string
	registerBorder: string
	loginBackground: string
	loginColour: string
	loginBorder: string
}

export const THEMES: Theme[] = [
	{
		id: 'graphite',
		name: 'Graphite Platinum',
		sky: 'radial-gradient(120% 55% at 50% -8%, rgba(198,208,230,.15), rgba(198,208,230,0) 60%), linear-gradient(180deg, #0d0e11 0%, #111318 44%, #090a0d 100%)',
		base: '#0f1115',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 44%, rgba(0,0,0,.55) 100%)',
		frame: 'rgba(214,222,238,.16)',
		grain: 0.05,
		headingColour: '#ffffff',
		subColour: '#c9cdd6',
		registerBackground: '#f2f4f7',
		registerColour: '#0b0c0f',
		registerBorder: 'rgba(255,255,255,.5)',
		loginBackground: 'rgba(255,255,255,.05)',
		loginColour: '#eef0f4',
		loginBorder: 'rgba(214,222,238,.26)',
	},
	{
		id: 'espresso',
		name: 'Espresso Gold',
		sky: 'radial-gradient(95% 60% at 50% 112%, rgba(198,163,102,.22), rgba(198,163,102,0) 62%), linear-gradient(180deg, #0a0806 0%, #14100b 55%, #0b0805 100%)',
		base: '#100c08',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 40%, rgba(0,0,0,.62) 100%)',
		frame: 'rgba(198,163,102,.20)',
		grain: 0.06,
		headingColour: '#f6efe2',
		subColour: '#c9bda6',
		registerBackground: '#e3c894',
		registerColour: '#171006',
		registerBorder: 'rgba(255,238,205,.45)',
		loginBackground: 'rgba(198,163,102,.08)',
		loginColour: '#efe6d6',
		loginBorder: 'rgba(198,163,102,.32)',
	},
	{
		id: 'ink',
		name: 'Ink Satin',
		sky: 'radial-gradient(120% 45% at 50% 0%, rgba(150,180,235,.20), rgba(150,180,235,0) 62%), linear-gradient(180deg, #0b1220 0%, #0d1626 40%, #080d16 100%)',
		base: '#0c1322',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 42%, rgba(0,0,0,.55) 100%)',
		frame: null,
		rule: 'rgba(170,195,240,.22)',
		grain: 0.05,
		headingColour: '#f2f6ff',
		subColour: '#b9c6dd',
		registerBackground: '#f4f7fc',
		registerColour: '#0a0f18',
		registerBorder: 'rgba(255,255,255,.45)',
		loginBackground: 'rgba(255,255,255,.04)',
		loginColour: '#e6ebf5',
		loginBorder: 'rgba(200,215,240,.24)',
	},
	{
		id: 'oxblood',
		name: 'Oxblood Noir',
		sky: 'radial-gradient(80% 70% at 0% 40%, rgba(216,150,150,.16), rgba(216,150,150,0) 62%), linear-gradient(180deg, #0b0607 0%, #130a0c 50%, #080405 100%)',
		base: '#0f0709',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 40%, rgba(0,0,0,.64) 100%)',
		frame: 'rgba(216,150,150,.18)',
		grain: 0.06,
		headingColour: '#fbf1f1',
		subColour: '#cbb2b2',
		registerBackground: '#f3e6e6',
		registerColour: '#150809',
		registerBorder: 'rgba(255,240,240,.42)',
		loginBackground: 'rgba(216,150,150,.07)',
		loginColour: '#f0e2e2',
		loginBorder: 'rgba(216,150,150,.30)',
	},
	{
		id: 'forest',
		name: 'Forest Obsidian',
		sky: 'radial-gradient(90% 55% at 50% 108%, rgba(160,190,150,.16), rgba(160,190,150,0) 62%), linear-gradient(180deg, #060a08 0%, #0b1310 52%, #050907 100%)',
		base: '#08100c',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 40%, rgba(0,0,0,.62) 100%)',
		frame: 'rgba(180,200,170,.14)',
		grain: 0.06,
		headingColour: '#f0f5ee',
		subColour: '#b5c3ad',
		registerBackground: '#eef3ea',
		registerColour: '#08100a',
		registerBorder: 'rgba(240,255,235,.40)',
		loginBackground: 'rgba(180,200,170,.06)',
		loginColour: '#e6ece4',
		loginBorder: 'rgba(180,200,170,.24)',
	},
	{
		id: 'slate',
		name: 'Slate Halo',
		sky: 'radial-gradient(60% 34% at 50% 38%, rgba(196,210,235,.20), rgba(196,210,235,0) 70%), linear-gradient(180deg, #0b0e13 0%, #0e1219 60%, #090b10 100%)',
		base: '#0c0f15',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 46%, rgba(0,0,0,.55) 100%)',
		frame: null,
		grain: 0.04,
		headingColour: '#ffffff',
		subColour: '#c2c9d6',
		registerBackground: '#f5f7fa',
		registerColour: '#0a0c10',
		registerBorder: 'rgba(255,255,255,.5)',
		loginBackground: 'rgba(255,255,255,.04)',
		loginColour: '#e8ecf2',
		loginBorder: 'rgba(190,205,235,.22)',
	},
	{
		id: 'doubleframe',
		name: 'Double Frame',
		sky: 'linear-gradient(180deg, #08090c 0%, #0c0e13 55%, #07080b 100%)',
		base: '#090b0f',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 44%, rgba(0,0,0,.60) 100%)',
		frame: 'rgba(226,232,244,.22)',
		innerFrame: 'rgba(226,232,244,.10)',
		grain: 0.04,
		headingColour: '#ffffff',
		subColour: '#c6ccd8',
		registerBackground: 'transparent',
		registerColour: '#f4f6fa',
		registerBorder: 'rgba(226,232,244,.42)',
		loginBackground: 'transparent',
		loginColour: '#dfe4ee',
		loginBorder: 'rgba(226,232,244,.24)',
	},
	{
		id: 'brackets',
		name: 'Top Brackets',
		sky: 'linear-gradient(180deg, #07080a 0%, #0b0d11 60%, #060708 100%)',
		base: '#08090c',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 44%, rgba(0,0,0,.58) 100%)',
		frame: null,
		brackets: true,
		rule: 'rgba(220,228,240,.24)',
		grain: 0.04,
		headingColour: '#ffffff',
		subColour: '#c3c9d4',
		registerBackground: '#f6f8fb',
		registerColour: '#08090c',
		registerBorder: 'rgba(255,255,255,.45)',
		loginBackground: 'transparent',
		loginColour: '#e4e9f1',
		loginBorder: 'rgba(220,228,240,.28)',
	},
	{
		id: 'horizon',
		name: 'Horizon Light',
		sky: 'radial-gradient(120% 45% at 50% 96%, rgba(150,190,255,.18), rgba(150,190,255,0) 62%), linear-gradient(180deg, #060a14 0%, #0a1120 64%, #0e1830 100%)',
		base: '#0a1120',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 42%, rgba(0,0,0,.58) 100%)',
		frame: null,
		rule: 'rgba(170,205,255,.18)',
		grain: 0.05,
		headingColour: '#f4f8ff',
		subColour: '#b7c6e0',
		registerBackground: 'rgba(255,255,255,.92)',
		registerColour: '#08101e',
		registerBorder: 'rgba(210,230,255,.55)',
		loginBackground: 'rgba(160,200,255,.10)',
		loginColour: '#e7edfb',
		loginBorder: 'rgba(180,205,255,.26)',
	},
	{
		id: 'gunmetal',
		name: 'Brushed Gunmetal',
		sky: 'repeating-linear-gradient(90deg, rgba(255,255,255,.030) 0px, rgba(255,255,255,.030) 1px, rgba(255,255,255,0) 1px, rgba(255,255,255,0) 3px), linear-gradient(115deg, rgba(255,255,255,.07) 0%, rgba(255,255,255,0) 42%), linear-gradient(180deg, #101216 0%, #0b0d11 60%, #070809 100%)',
		base: '#0d0f13',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 44%, rgba(0,0,0,.60) 100%)',
		frame: 'rgba(210,218,232,.14)',
		grain: 0.03,
		headingColour: '#ffffff',
		subColour: '#c4cad5',
		registerBackground: 'linear-gradient(180deg, #f2f4f7 0%, #d7dbe2 100%)',
		registerColour: '#0a0c0f',
		registerBorder: 'rgba(255,255,255,.5)',
		loginBackground: 'linear-gradient(180deg, rgba(255,255,255,.09) 0%, rgba(255,255,255,.02) 100%)',
		loginColour: '#eef1f5',
		loginBorder: 'rgba(210,220,235,.28)',
	},
	{
		id: 'velvet',
		name: 'Velvet Champagne',
		sky: 'radial-gradient(80% 60% at 20% 10%, rgba(150,110,150,.18), rgba(150,110,150,0) 60%), radial-gradient(90% 60% at 50% 110%, rgba(212,190,150,.14), rgba(212,190,150,0) 62%), linear-gradient(180deg, #0b070c 0%, #120c14 50%, #0a060b 100%)',
		base: '#0e0910',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 40%, rgba(0,0,0,.62) 100%)',
		frame: 'rgba(212,190,150,.18)',
		grain: 0.06,
		headingColour: '#fdf6ef',
		subColour: '#c9bcae',
		registerBackground: 'linear-gradient(180deg, #e8d6b8 0%, #c9ae86 100%)',
		registerColour: '#150f08',
		registerBorder: 'rgba(255,240,215,.45)',
		loginBackground: 'rgba(212,190,150,.07)',
		loginColour: '#efe6dc',
		loginBorder: 'rgba(212,190,150,.28)',
	},
	{
		id: 'marble',
		name: 'Midnight Marble',
		sky: 'linear-gradient(180deg, #07080b 0%, #0a0c12 55%, #06070a 100%)',
		base: '#08090d',
		vignette: 'radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,0) 42%, rgba(0,0,0,.62) 100%)',
		frame: 'rgba(200,215,240,.13)',
		grain: 0.04,
		headingColour: '#ffffff',
		subColour: '#b8c0cf',
		registerBackground: '#ffffff',
		registerColour: '#07080b',
		registerBorder: 'rgba(255,255,255,.5)',
		loginBackground: 'rgba(255,255,255,.03)',
		loginColour: '#e7ecf5',
		loginBorder: 'rgba(200,215,240,.22)',
	},
]

export function themeById(id: string): Theme {
	return THEMES.find(theme => theme.id === id) ?? THEMES[0]
}
