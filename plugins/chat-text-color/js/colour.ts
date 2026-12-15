/*
 * Part of Chat Text Color, which is free software under the GNU General Public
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

/** The colour a message's text should take. */
export function colourFor(settings: Settings, id: string): number | null {
	if (settings.mode === 'solid') return toInt(settings.colour)
	const hue = (stepOf(id, settings.cycle) * 360) / Math.max(1, settings.cycle)
	return toInt(hueHex(hue))
}

/** The hex a message's text should take, for the preview and the log. */
export function hexFor(settings: Settings, id: string): string {
	if (settings.mode === 'solid') return settings.colour.toUpperCase()
	const hue = (stepOf(id, settings.cycle) * 360) / Math.max(1, settings.cycle)
	return hueHex(hue)
}
