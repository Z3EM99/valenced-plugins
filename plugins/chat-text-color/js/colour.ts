/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { processColor } from 'react-native'
import type { Settings } from './store'

/** A #RRGGBB string as the int the chat view takes, or null if it will not parse. */
export function toInt(value: string): number | null {
	try {
		const processed = processColor(value as never)
		return typeof processed === 'number' ? processed : null
	} catch {
		return null
	}
}

/** #RRGGBB for a hue, so the same value goes to the preview and to the row. */
export function hueHex(hue: number, saturation = 85, lightness = 66): string {
	const h = ((hue % 360) + 360) % 360
	const s = saturation / 100
	const l = lightness / 100
	const c = (1 - Math.abs(2 * l - 1)) * s
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
	const m = l - c / 2
	const [r, g, b] =
		h < 60
			? [c, x, 0]
			: h < 120
				? [x, c, 0]
				: h < 180
					? [0, c, x]
					: h < 240
						? [0, x, c]
						: h < 300
							? [x, 0, c]
							: [c, 0, x]
	const channel = (value: number) =>
		Math.round((value + m) * 255)
			.toString(16)
			.padStart(2, '0')
	return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase()
}

/** A stable number for a message id, so a message keeps its colour as rows are redrawn. */
export function hashOf(text: string): number {
	let hash = 2166136261
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index)
		hash = Math.imul(hash, 16777619)
	}
	return hash >>> 0
}

/** Which step of the wheel a message sits on, for the rainbow. */
export function stepOf(id: string, cycle: number): number {
	return hashOf(id) % Math.max(1, cycle)
}

/** The lightness in use, which brightness sets and every mode shares. */
export function lightOf(settings: Settings): number {
	return Math.min(100, Math.max(0, hexToHsl(settings.colour).light))
}

/** The colour a message's text should take. */
export function colourFor(settings: Settings, id: string): number | null {
	if (settings.mode === 'solid') return toInt(settings.colour)
	const hue = (stepOf(id, settings.cycle) * 360) / Math.max(1, settings.cycle)
	return toInt(hueHex(hue, 85, lightOf(settings)))
}

/** The hex a message's text should take, for the preview and the log. */
export function hexFor(settings: Settings, id: string): string {
	if (settings.mode === 'solid') return settings.colour.toUpperCase()
	const hue = (stepOf(id, settings.cycle) * 360) / Math.max(1, settings.cycle)
	return hueHex(hue, 85, lightOf(settings))
}

/** The lightness the wheel picture was drawn at. */
export const WHEEL_LIGHT = 60

/**
 * The wash that makes the wheel picture show another brightness: white above 60,
 * black below it. Mixing the picture with white or black moves the lightness and
 * leaves every hue and saturation exactly where they were, so the wheel shows
 * the colour a tap would really give.
 */
export function wheelWash(light: number): { colour: string; opacity: number } {
	const l = Math.min(100, Math.max(0, light))
	if (l >= WHEEL_LIGHT) {
		return {
			colour: '#FFFFFF',
			opacity: (l - WHEEL_LIGHT) / (100 - WHEEL_LIGHT),
		}
	}
	return { colour: '#000000', opacity: (WHEEL_LIGHT - l) / WHEEL_LIGHT }
}

/** A #RRGGBB string as hue, saturation and lightness, for the colour wheel. */
export function hexToHsl(hex: string): {
	hue: number
	sat: number
	light: number
} {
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
