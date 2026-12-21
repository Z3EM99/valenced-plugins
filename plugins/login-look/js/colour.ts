/*
 * The colour maths for the picker, taken from Custom Text Color (GNU General
 * Public License, version 3 or later), which drew the wheel this plugin shows.
 * Only what Login Look needs is here: a hex to hue, saturation and lightness and
 * back, and the wash that shows another brightness on the wheel picture.
 */

/** The lightness the wheel picture was drawn at. */
export const WHEEL_LIGHT = 60

/** The seven quick colours offered under the wheel. */
export const QUICK: Array<[string, string]> = [
	['#F2F3F5', 'White'],
	['#57F287', 'Mint'],
	['#5DADEC', 'Sky'],
	['#A78BFA', 'Violet'],
	['#FF7EB6', 'Rose'],
	['#FEE75C', 'Amber'],
	['#F0A46B', 'Peach'],
]

/** #RRGGBB for a hue, so the same value goes to the ring and to the piece. */
export function hueHex(hue: number, saturation = 85, lightness = 66): string {
	const h = ((hue % 360) + 360) % 360
	const s = Math.max(0, Math.min(100, saturation)) / 100
	const l = Math.max(0, Math.min(100, lightness)) / 100
	const c = (1 - Math.abs(2 * l - 1)) * s
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
	const m = l - c / 2
	const [r, g, b] =
		h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
	const channel = (value: number) =>
		Math.round((value + m) * 255)
			.toString(16)
			.padStart(2, '0')
	return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase()
}

/** A #RRGGBB string as hue, saturation and lightness, for the colour wheel. */
export function hexToHsl(hex: string): { hue: number; sat: number; light: number } {
	const match = /^#?([0-9a-fA-F]{6})$/.exec(String(hex).trim())
	if (!match) return { hue: 0, sat: 0, light: 60 }
	const int = Number.parseInt(match[1], 16)
	const r = ((int >> 16) & 255) / 255
	const g = ((int >> 8) & 255) / 255
	const b = (int & 255) / 255
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const light = (max + min) / 2
	const delta = max - min
	if (delta === 0) return { hue: 0, sat: 0, light: light * 100 }
	const sat = delta / (1 - Math.abs(2 * light - 1))
	let hue: number
	if (max === r) hue = ((g - b) / delta) % 6
	else if (max === g) hue = (b - r) / delta + 2
	else hue = (r - g) / delta + 4
	hue *= 60
	if (hue < 0) hue += 360
	return { hue, sat: sat * 100, light: light * 100 }
}

/**
 * The wash that makes the wheel picture show another brightness: white above 60,
 * black below it. Mixing the picture with white or black moves the lightness and
 * leaves every hue and saturation where they were, so the wheel shows the colour
 * a tap would really give.
 */
export function wheelWash(light: number): { colour: string; opacity: number } {
	const l = Math.max(0, Math.min(100, light))
	// Never all the way: at the ends the wash would hide the wheel behind a flat
	// disc and leave nothing to aim at. A little of the wheel always shows.
	const CAP = 0.88
	const raw = l >= WHEEL_LIGHT ? (l - WHEEL_LIGHT) / (100 - WHEEL_LIGHT) : (WHEEL_LIGHT - l) / WHEEL_LIGHT
	return { colour: l >= WHEEL_LIGHT ? '#FFFFFF' : '#000000', opacity: Math.min(CAP, raw) }
}

/** A colour as the picker reads it: six hex digits, or null when it is not one. */
export function readHex(text: string): string | null {
	const code = String(text).trim().toUpperCase()
	const withHash = code.startsWith('#') ? code : `#${code}`
	return /^#[0-9A-F]{6}$/.test(withHash) ? withHash : null
}

/** The wheel's size: a square that fits the sheet and never outgrows the phone. */
export function wheelSize(sheetWidth: number, windowWidth: number, windowHeight: number): number {
	const inner = sheetWidth > 0 ? sheetWidth : windowWidth - 32
	const heightCap = Math.max(150, Math.round(windowHeight * 0.42))
	return Math.max(140, Math.min(260, inner, heightCap))
}
