/**
 * The six shapes a logo can take, and how each one is cut.
 *
 * Five are corner maths the app already draws: a square, two radii, a circle and
 * an arch. The squircle is a real superellipse, which no corner radius can make,
 * so it is cut with a path when the app's SVG components can be found, and falls
 * back to the closest corner maths when they cannot.
 */

import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

export type LogoShape = 'square' | 'small' | 'large' | 'circle' | 'squircle' | 'arch'

/** In the order they are offered, which is the order of the preview he was shown. */
export const LOGO_SHAPES: Array<[LogoShape, string]> = [
	['square', 'Square'],
	['small', 'Small radius'],
	['large', 'Large radius'],
	['circle', 'Circle'],
	['squircle', 'Squircle'],
	['arch', 'Arch'],
]

export function isLogoShape(value: unknown): value is LogoShape {
	return LOGO_SHAPES.some(([id]) => id === value)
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

/** The app's SVG components, found once. Null means the path cannot be drawn. */
let svg: any = null
let looked = false

export function svgParts(): any {
	if (looked) return svg
	looked = true
	try {
		const found: any = lookupModule(withProps('Svg', 'Path', 'ClipPath'))
		if (found && typeof found.Svg === 'function' && typeof found.Path === 'function') svg = found
	} catch {
		svg = null
	}
	return svg
}
