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

/**
 * The shapes a drawn style paints over its colour. They are drawn with plain views,
 * no images: the whole set costs a few hundred bytes in the bundle instead of a
 * folder of pictures, and every one of them is our own shape, not anyone's artwork.
 */
export type Pattern = 'dots' | 'paws' | 'stripes' | 'waves' | 'stars' | 'confetti' | 'hearts' | 'petals' | 'snow' | 'leaves' | 'rings' | 'zigzag'

export interface Preset {
	/** Stable id, kept in storage: the name may be translated, this may not. */
	id: string
	/** The name on the screen. */
	name: string
	/** One colour for a solid style, two or more for a gradient. */
	stops: string[]
	/** A shape drawn over the colour, for the styles we drew ourselves. */
	pattern?: Pattern
	/** The colour of that shape. */
	accent?: string
}

export const PRESETS: Preset[] = [
	{ id: 'default', name: 'Default', stops: ['#3B82F6'] },
	{ id: 'graphite', name: 'Graphite', stops: ['#4E5058'] },
	{ id: 'cyberpunk', name: 'Cyberpunk', stops: ['#7C3AED', '#BE185D'] },
	{ id: 'mango', name: 'Mango', stops: ['#F59E0B'] },
	{ id: 'pulse', name: 'Pulse', stops: ['#EC4899'] },
	{ id: 'energy', name: 'Energy', stops: ['#14B8A6'] },
	{ id: 'aurora', name: 'Aurora', stops: ['#60A5FA', '#A78BFA'] },
	{ id: 'tide', name: 'Tide', stops: ['#14B8A6', '#3B82F6'] },
	{ id: 'plum', name: 'Plum', stops: ['#7E22CE'] },
	{ id: 'saffron', name: 'Saffron', stops: ['#EAB308'] },
	{ id: 'forest', name: 'Forest', stops: ['#16A34A'] },
	{ id: 'rose', name: 'Rose', stops: ['#F43F5E'] },
	{ id: 'indigo', name: 'Indigo', stops: ['#4F46E5'] },

	// Our own drawn styles. Each one is a colour or a gradient the jar can already
	// paint, with a shape over it that the preview draws. The phone shows the colour
	// today and the shape when the jar learns the pattern keys, so a style is never
	// dead on his phone, only plainer.
	{ id: 'panda', name: 'Panda', stops: ['#F5F7FA', '#C7CCD4'], pattern: 'dots', accent: '#9AA0A8' },
	{ id: 'fox', name: 'Fox', stops: ['#F97316', '#EA580C'], pattern: 'leaves', accent: '#FFEDD5' },
	{ id: 'bunny', name: 'Bunny', stops: ['#FBCFE8', '#F9A8D4'], pattern: 'petals', accent: '#FFFFFF' },
	{ id: 'kitty', name: 'Kitty', stops: ['#4B5563', '#1F2937'], pattern: 'paws', accent: '#6B7280' },
	{ id: 'penguin', name: 'Penguin', stops: ['#0F172A', '#334155'], pattern: 'snow', accent: '#64748B' },
	{ id: 'bee', name: 'Bee', stops: ['#FACC15', '#F59E0B'], pattern: 'stripes', accent: '#4E8DA2' },
	// The id matches the one the jar draws for this style: "snow-day", hyphen and all.
	{ id: 'snow-day', name: 'Snow day', stops: ['#DBEAFE', '#93C5FD'], pattern: 'snow', accent: '#94A3B8' },
	{ id: 'blossom', name: 'Blossom', stops: ['#FCE7F3', '#F9A8D4'], pattern: 'petals', accent: '#F472B6' },
	{ id: 'autumn', name: 'Autumn', stops: ['#92400E', '#B45309'], pattern: 'leaves', accent: '#451A03' },
	{ id: 'summer', name: 'Summer', stops: ['#FDE047', '#FB923C'], pattern: 'waves', accent: '#4293AE' },
	{ id: 'cloudy', name: 'Cloudy', stops: ['#E0E7FF', '#A5B4FC'], pattern: 'waves', accent: '#64A0B4' },
	{ id: 'moonlight', name: 'Moonlight', stops: ['#1E1B4B', '#4338CA'], pattern: 'stars', accent: '#A16207' },
	{ id: 'starry', name: 'Starry', stops: ['#312E81', '#7C3AED'], pattern: 'stars', accent: '#02025E' },
	{ id: 'party', name: 'Party', stops: ['#F472B6', '#A78BFA', '#67E8F9'], pattern: 'confetti', accent: '#FDFDA1' },
	{ id: 'sakura', name: 'Sakura', stops: ['#FBCFE8', '#C4B5FD'], pattern: 'rings', accent: '#A78BFA' },
	{ id: 'citrus', name: 'Citrus', stops: ['#FDE047', '#22C55E'], pattern: 'zigzag', accent: '#78965A' },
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

/** One shape of a drawn style, as a fraction of the pill it sits in. */
export interface Shape {
	/** Left and top as fractions of the pill, 0 to 1. */
	x: number
	y: number
	/** Size in dp. */
	w: number
	h: number
	/** Turn, in degrees. */
	rotate: number
	/** A ring instead of a filled shape. */
	ring?: boolean
}

/** A tiny deterministic generator, so a style draws the same way every time. */
function spread(seed: number, count: number, shape: (n: number) => Shape): Shape[] {
	let state = seed
	const next = () => {
		state = (state * 1664525 + 1013904223) % 4294967296
		return state / 4294967296
	}
	const shapes: Shape[] = []
	for (let index = 0; index < count; index++) {
		shapes.push({ ...shape(next()), x: 0.08 + next() * 0.82, y: 0.1 + next() * 0.7 })
	}
	return shapes
}

/**
 * The shapes a pattern paints over its colour.
 *
 * They are plain rectangles, circles and rings, drawn with the same views everything
 * else here is drawn with: no pictures, so the whole set of styles costs a few
 * hundred bytes rather than a folder of artwork.
 */
export function patternShapes(kind: Pattern | undefined): Shape[] {
	switch (kind) {
		case 'dots':
			return spread(11, 9, () => ({ x: 0, y: 0, w: 6, h: 6, rotate: 0 }))
		case 'paws':
			return spread(23, 3, () => ({ x: 0, y: 0, w: 12, h: 12, rotate: 0 })).concat(
				spread(29, 6, () => ({ x: 0, y: 0, w: 5, h: 5, rotate: 0 })),
			)
		case 'stripes':
			return spread(37, 5, () => ({ x: 0, y: 0, w: 7, h: 46, rotate: 24 }))
		case 'waves':
			return spread(41, 8, () => ({ x: 0, y: 0, w: 9, h: 9, rotate: 0, ring: true }))
		case 'stars':
			return spread(43, 7, () => ({ x: 0, y: 0, w: 6, h: 6, rotate: 45 }))
		case 'confetti':
			return spread(47, 10, () => ({ x: 0, y: 0, w: 8, h: 4, rotate: 35 }))
		case 'hearts':
			return spread(53, 3, () => ({ x: 0, y: 0, w: 9, h: 9, rotate: 45 }))
		case 'petals':
			return spread(59, 8, () => ({ x: 0, y: 0, w: 7, h: 11, rotate: 30 }))
		case 'snow':
			return spread(61, 9, () => ({ x: 0, y: 0, w: 5, h: 5, rotate: 45 }))
		case 'leaves':
			return spread(67, 7, () => ({ x: 0, y: 0, w: 8, h: 13, rotate: 40 }))
		case 'rings':
			return spread(71, 7, () => ({ x: 0, y: 0, w: 11, h: 11, rotate: 0, ring: true }))
		case 'zigzag':
			return spread(73, 10, () => ({ x: 0, y: 0, w: 7, h: 4, rotate: 45 }))
		default:
			return []
	}
}
