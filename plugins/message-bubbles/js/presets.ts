/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The bubble styles, named the way TikTok names them, because that is the screen he
 * pointed at and asked for. A preset carries one colour, or the stops of a gradient.
 *
 * Nothing here draws the artwork styles (Cookie pal, Capybara, Frog, Doge): that is
 * TikTok's own art. A slot is left for image styles at the end of the list.
 */

export interface Preset {
	/** Stable id, kept in storage: the name may be translated, this may not. */
	id: string
	/** The name on the screen, exactly as TikTok writes it. */
	name: string
	/** One colour for a solid style, two or more for a gradient. */
	stops: string[]
}

export const PRESETS: Preset[] = [
	{ id: 'default', name: 'Default', stops: ['#3B82F6'] },
	{ id: 'graphite', name: 'Graphite', stops: ['#4E5058'] },
	{ id: 'cyberpunk', name: 'Cyberpunk', stops: ['#7C3AED', '#EC4899'] },
	{ id: 'mango', name: 'Mango', stops: ['#F59E0B'] },
	{ id: 'pulse', name: 'Pulse', stops: ['#EC4899'] },
	{ id: 'energy', name: 'Energy', stops: ['#14B8A6'] },
	{ id: 'aurora', name: 'Aurora', stops: ['#3B82F6', '#8B5CF6'] },
	{ id: 'tide', name: 'Tide', stops: ['#14B8A6', '#3B82F6'] },
	{ id: 'plum', name: 'Plum', stops: ['#7E22CE'] },
	{ id: 'saffron', name: 'Saffron', stops: ['#EAB308'] },
	{ id: 'forest', name: 'Forest', stops: ['#16A34A'] },
	{ id: 'rose', name: 'Rose', stops: ['#F43F5E'] },
	{ id: 'indigo', name: 'Indigo', stops: ['#4F46E5'] },
]

/** The preset with this id, or nothing when storage names one that is not here. */
export function presetById(id: string | undefined | null): Preset | undefined {
	if (!id) return undefined
	return PRESETS.find(preset => preset.id === id)
}

/** Whether a preset is drawn as a gradient rather than one colour. */
export function isGradient(preset: Preset | undefined): boolean {
	return !!preset && preset.stops.length > 1
}

/** The colour a preset paints until the jar can draw a gradient: its first stop. */
export function firstStop(preset: Preset | undefined): string {
	return preset?.stops[0] ?? ''
}

/** The stops a preset sends to the jar, or nothing for a solid style. */
export function gradientStops(preset: Preset | undefined): string[] {
	return isGradient(preset) ? [...(preset as Preset).stops] : []
}

function channel(hex: string, at: number): number {
	const value = Number.parseInt(hex.replace('#', '').slice(at, at + 2), 16)
	return Number.isFinite(value) ? value : 0
}

function toHex(value: number): string {
	return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase()
}

/**
 * The colour a fraction of the way along a gradient: the stops are spaced evenly, and
 * the answer is a plain #RRGGBB the preview can draw with no extra dependency.
 */
export function mixStops(stops: string[], t: number): string {
	if (stops.length === 0) return '#000000'
	if (stops.length === 1) return stops[0].toUpperCase()
	const clamped = Math.min(1, Math.max(0, t))
	const span = stops.length - 1
	const at = Math.min(span - 1, Math.floor(clamped * span))
	const part = clamped * span - at
	const from = stops[at]
	const to = stops[at + 1]
	return `#${toHex(channel(from, 0) + (channel(to, 0) - channel(from, 0)) * part)}${toHex(
		channel(from, 2) + (channel(to, 2) - channel(from, 2)) * part,
	)}${toHex(channel(from, 4) + (channel(to, 4) - channel(from, 4)) * part)}`
}

/** How many strips the preview paints a gradient with. */
export const GRADIENT_STEPS = 12
