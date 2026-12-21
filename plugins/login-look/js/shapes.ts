/**
 * The shapes a logo can take, and how each one is cut.
 *
 * The eleven photo shapes he picked out of another app's picker, in his order,
 * and nothing else: he reads a corner radius as an edge treatment, not a shape,
 * so the old square-and-radii tiles are gone.
 *
 * Circle and rounded square are corner maths the app draws by itself, and the
 * leaf is two corners. The rest are outlines no corner radius can make, so each
 * one is computed from its own geometry rather than traced: a superellipse, a
 * polar ring, a star's own vertices, a sheet with a corner taken off. That
 * matters because a shape that quietly turns into a rounded square is worse than
 * a shape that is not offered, so the ones that need a path are only offered
 * when the path can actually be drawn. Picking none keeps the plain square the
 * logo has always been.
 */

import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log } from './log'

/** The shapes offered, in his order. */
export type PhotoShape = 'circle' | 'squircle' | 'rounded' | 'leaf' | 'clover' | 'hexagon' | 'badge' | 'star' | 'bubble' | 'starburst' | 'cut'

/** Shapes 1.0.12 offered and 1.0.13 no longer does. A logo set to one of them
 *  keeps its look rather than jumping to a plain box; none is offered. */
export type OldShape = 'square' | 'small' | 'large' | 'arch'

export type LogoShape = PhotoShape | OldShape

/** In the order he listed them. */
export const LOGO_SHAPES: Array<[PhotoShape, string]> = [
	['circle', 'Circle'],
	['squircle', 'Squircle'],
	['rounded', 'Rounded square'],
	['leaf', 'Leaf'],
	['clover', 'Clover'],
	['hexagon', 'Hexagon'],
	['badge', 'Badge'],
	['star', 'Star'],
	['bubble', 'Speech bubble'],
	['starburst', 'Starburst'],
	['cut', 'Cut corner'],
]

/** The shapes that need a path. The others are corner maths. */
export const PATH_SHAPES: PhotoShape[] = ['squircle', 'clover', 'hexagon', 'badge', 'star', 'bubble', 'starburst', 'cut']

export function isLogoShape(value: unknown): value is LogoShape {
	return LOGO_SHAPES.some(([id]) => id === value) || ['square', 'small', 'large', 'arch'].includes(String(value))
}

/** Corner maths for a shape, at the size the logo is drawn. */
export function shapeCorners(shape: LogoShape, size: number): Record<string, number> {
	const small = Math.round(size * 0.125)
	const large = Math.round(size * 0.42)
	switch (shape) {
		case 'small':
			return { borderRadius: small }
		case 'large':
			return { borderRadius: large }
		case 'circle':
			return { borderRadius: Math.round(size / 2) }
		case 'arch':
			// A half circle on top, a straight foot: exact, no path needed.
			return { borderTopLeftRadius: Math.round(size / 2), borderTopRightRadius: Math.round(size / 2), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }
		case 'squircle':
			// Only used when the SVG path cannot be drawn.
			return { borderRadius: Math.round(size * 0.3) }
		case 'rounded':
			return { borderRadius: Math.round(size * 0.22) }
		case 'leaf':
			// One round corner at the top left, one at the bottom right, the other
			// two square: the leaf he showed.
			return { borderTopLeftRadius: Math.round(size / 2), borderBottomRightRadius: Math.round(size / 2), borderTopRightRadius: 0, borderBottomLeftRadius: 0 }
		default:
			return { borderRadius: 0 }
	}
}

/**
 * A superellipse, |x|^n + |y|^n = 1 with n = 4, as an SVG path in a box of
 * `size`. Straight from the shape's own maths rather than a hand-drawn guess:
 * the curve is sampled at 32 steps and joined with lines, which at logo size is
 * smooth to the eye and cheap to draw.
 */
export function squirclePath(size: number, steps = 32): string {
	const half = size / 2
	const n = 4
	const points: string[] = []
	for (let i = 0; i <= steps; i++) {
		const t = (i / steps) * Math.PI * 2
		const cos = Math.cos(t)
		const sin = Math.sin(t)
		const x = half + half * Math.sign(cos) * Math.pow(Math.abs(cos), 2 / n)
		const y = half + half * Math.sign(sin) * Math.pow(Math.abs(sin), 2 / n)
		points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
	}
	return `${points.join(' ')} Z`
}

/** A ring of points from a polar radius, as a closed path. */
function polarPath(size: number, radiusAt: (t: number) => number, steps = 96): string {
	const half = size / 2
	const points: string[] = []
	for (let i = 0; i < steps; i++) {
		const t = (i / steps) * Math.PI * 2
		const r = Math.max(0, Math.min(1, radiusAt(t))) * half
		const x = half + Math.cos(t) * r
		const y = half + Math.sin(t) * r
		points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
	}
	return `${points.join(' ')} Z`
}

/**
 * Points joined as a closed path, with the corners rounded by `radius` when one
 * is given. Each corner is cut back along both of its edges by the same amount
 * and joined with a curve through the corner itself, so the outline is a real
 * rounded corner rather than a shorter one. The cut-back is capped at just under
 * half of the shorter edge, so a radius bigger than the shape can take rounds the
 * corner as far as it can and never folds the outline over itself.
 */
function polygonPath(size: number, points: Array<[number, number]>, radius = 0): string {
	const half = size / 2
	const flat = points.map(([x, y]): [number, number] => [half + x * half, half + y * half])
	const at = (p: [number, number]) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`
	if (radius <= 0) return `${flat.map((p, i) => `${i === 0 ? 'M' : 'L'}${at(p)}`).join(' ')} Z`
	const n = flat.length
	let out = ''
	for (let i = 0; i < n; i++) {
		const v = flat[i]
		const prev = flat[(i - 1 + n) % n]
		const next = flat[(i + 1) % n]
		const toPrev = Math.hypot(prev[0] - v[0], prev[1] - v[1]) || 1
		const toNext = Math.hypot(next[0] - v[0], next[1] - v[1]) || 1
		const back = Math.min(radius, toPrev * 0.49, toNext * 0.49)
		const a: [number, number] = [v[0] + ((prev[0] - v[0]) / toPrev) * back, v[1] + ((prev[1] - v[1]) / toPrev) * back]
		const b: [number, number] = [v[0] + ((next[0] - v[0]) / toNext) * back, v[1] + ((next[1] - v[1]) / toNext) * back]
		out += `${i === 0 ? 'M' : 'L'}${at(a)} Q${at(v)} ${at(b)}`
	}
	return `${out} Z`
}

/**
 * The outline of a photo shape in a box of `size`, or null for a shape a corner
 * makes. `radius` rounds the outline's own corners: the shapes with straight
 * corners take it, the ones that are already all curve have none to round.
 */
export function shapePath(shape: LogoShape, size: number, radius = 0): string | null {
	switch (shape) {
		case 'clover':
			// Four lobes: full at the axes, drawn in between them.
			return polarPath(size, t => 0.55 + 0.45 * Math.pow(Math.abs(Math.cos(2 * t)), 0.5))
		case 'badge':
			// Eight soft scallops.
			return polarPath(size, t => 0.72 + 0.28 * Math.pow(Math.abs(Math.cos(4 * t)), 0.5))
		case 'starburst':
			// Sixteen sharp points.
			return polarPath(size, t => 0.7 + 0.3 * Math.pow(Math.abs(Math.cos(8 * t)), 2))
		case 'hexagon': {
			const points: Array<[number, number]> = []
			for (let i = 0; i < 6; i++) {
				const angle = -Math.PI / 2 + (i * Math.PI) / 3
				points.push([Math.cos(angle), Math.sin(angle)])
			}
			return polygonPath(size, points, radius)
		}
		case 'star': {
			// Five points, straight edges, the inner radius a little under half.
			const points: Array<[number, number]> = []
			for (let i = 0; i < 10; i++) {
				const angle = -Math.PI / 2 + (i * Math.PI) / 5
				const r = i % 2 === 0 ? 1 : 0.44
				points.push([Math.cos(angle) * r, Math.sin(angle) * r])
			}
			return polygonPath(size, points, radius)
		}
		case 'bubble': {
			// A round bubble with a tail at the bottom left, as one outline.
			const half = size / 2
			const cx = half
			const cy = half * 0.92
			const r = half * 0.86
			const points: string[] = []
			const steps = 72
			for (let i = 0; i <= steps; i++) {
				const t = (i / steps) * Math.PI * 2
				const x = cx + Math.cos(t) * r
				const y = cy + Math.sin(t) * r * 0.94
				points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
			}
			// The tail: out of the lower left of the bubble, down to a point, back in.
			const tail = ` M${(cx - r * 0.62).toFixed(2)},${(cy + r * 0.62).toFixed(2)} L${(cx - r * 0.95).toFixed(2)},${(half * 1.98).toFixed(2)} L${(cx - r * 0.05).toFixed(2)},${(cy + r * 0.8).toFixed(2)} Z`
			return `${points.join(' ')} Z${tail}`
		}
		case 'cut': {
			// A sheet with one corner taken off, top right.
			const s = size
			const cut = s * 0.3
			if (radius <= 0) return `M0,0 L${(s - cut).toFixed(2)},0 L${s},${cut.toFixed(2)} L${s},${s} L0,${s} Z`
			// The same sheet, its four corners rounded.
			return polygonPath(
				size,
				[
					[-1, -1],
					[1 - (cut / s) * 2, -1],
					[1, -1 + (cut / s) * 2],
					[1, 1],
					[-1, 1],
				],
				radius,
			)
		}
		default:
			return null
	}
}

/** How a shape is cut when the app's SVG parts are there: the squircle keeps
 *  its own superellipse, the photo shapes take theirs, the rest need no path. */
export function cutFor(shape: LogoShape, size: number, radius = 0): string | null {
	if (shape === 'squircle') return squirclePath(size)
	return shapePath(shape, size, radius)
}

/** The app's SVG components, found once. Null means a path cannot be drawn. */
let svg: any = null
let looked = false

export function svgParts(): any {
	if (looked) return svg
	looked = true
	try {
		const found: any = lookupModule(withProps('Svg', 'Path', 'ClipPath'))
		// Every part the cut needs, not just two of them: a module that answers with
		// Svg and Path but no ClipPath would render an undefined component, and a
		// render that throws takes the whole sign-in screen down with it.
		const parts = ['Svg', 'Path', 'Defs', 'ClipPath', 'Rect']
		const complete =
			found &&
			parts.every(name => found[name] != null) &&
			(found.Image != null || found.SvgImage != null) &&
			typeof found.Svg === 'function' &&
			typeof found.Path === 'function'
		if (complete) svg = found
	} catch {
		svg = null
	}
	return svg
}

/** Forget the lookup so the probe can run again. Only the gate needs this: it
 *  proves both the build that finds the SVG parts and the one that does not. */
export function resetShapeProbe(): void {
	looked = false
	svg = null
	told = false
}

let told = false

/** The shapes this build can actually draw: the corner ones always, the rest
 *  only when the SVG parts were found. */
export function availableShapes(): Array<[PhotoShape, string]> {
	if (svgParts()) return LOGO_SHAPES
	if (!told) {
		told = true
		log("the app's SVG components were not found, so the shapes that need a path are not offered")
	}
	return LOGO_SHAPES.filter(([id]) => !PATH_SHAPES.includes(id))
}
