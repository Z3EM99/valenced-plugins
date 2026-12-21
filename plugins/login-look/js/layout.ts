/**
 * Where each piece ends up on the screen.
 *
 * The user sets a centre and a size for each piece; this turns that into a
 * place to draw it, and makes sure of two things on the way: a piece never
 * sits outside the phone, and two pieces never sit on each other. Where they
 * do not collide the arrangement is left exactly as the user set it, so two
 * pieces may share a line. When the whole arrangement is too tall for the
 * screen it is drawn smaller as a block rather than spilling off the bottom.
 *
 * Heights come from the pieces themselves, measured after they are drawn, so a
 * heading that wraps to three lines is three lines tall here too.
 */

import { pieces } from './store'
import type { Item, Layout, Piece } from './store'

/** How far from the phone's edge a piece's box may sit. */
export const EDGE = 16
/** The least clear space left between two pieces. Wide enough that the
 *  editor's frames, which sit 7 outside each box, still show a gap. */
export const GAP = 22
/** How far the editor's frame sticks out past a piece's box. */
export const FRAME = 7

/** The pieces the plugin starts with, in the order they are drawn. Anything he
 *  adds is drawn after them, in the order he added it. */
export const ORDER: Piece[] = ['logo', 'heading', 'subtitle', 'register', 'login']

export interface Box {
	left: number
	top: number
	width: number
	height: number
	/** Where the middle of the piece is drawn, after any shrinking to fit. */
	cx: number
	cy: number
	/** 1, or less when the block had to be drawn smaller to fit. */
	scale?: number
}

export type Boxes = Record<string, Box>

/** A piece's width, never wider than the phone can hold with its margins. */
export function boxWidth(fraction: number, width: number): number {
	return Math.min(fraction * width, width - 2 * EDGE)
}

/** A piece's height before it has been drawn once and measured. */
export function guessHeight(item: Item, key: Piece): number {
	// A box he shapes says its own height, and that is what the placement works
	// with: the collision maths must use the box he sees, not its contents.
	if (item.h) return item.h
	// The logo is a square box now, so a corner radius can make it a circle.
	if (item.kind === 'logo') return item.size
	if (item.kind === 'image') return item.size
	if (item.kind === 'button') return item.size * 3.4
	return item.size * 1.35
}

export interface Placed {
	box: Boxes
	/** 1, or less when the whole arrangement had to be drawn smaller to fit. */
	fit: number
}

/**
 * Place every visible piece.
 *
 * `anchor` is the piece the user is holding: it stays where they put it and the
 * others give way around it. With no anchor the piece lower in the draw order
 * gives way, so a piece that grows never buries the one above it.
 */
export function resolveLayout(
	layout: Layout,
	width: number,
	height: number,
	measured: Record<string, number> = {},
	anchor?: Piece | null,
): Placed {
	const live = pieces(layout).filter((key) => layout[key]?.visible !== false)
	const box: Boxes = {}

	for (const key of live) {
		const item = layout[key]
		const w = boxWidth(item.w, width)
		const h = measured[key] || guessHeight(item, key)
		const left = item.x * width - w / 2
		const top = item.y * height - item.size * 0.6
		box[key] = { left, top, width: w, height: h, cx: left + w / 2, cy: top + h / 2 }
	}

	// Across: a piece stays wholly inside the phone, however wide it is.
	for (const key of live) {
		const b = box[key]
		b.left = clamp(b.left, EDGE, width - EDGE - b.width)
	}

	// Where the pieces land is the user's: two of them may share a line, sit
	// beside each other, or leave a wide space between. The only rules are that
	// no two boxes land on each other and none leaves the phone. Overlap is
	// settled along the shorter way out, and the piece being held never gives
	// way, so dragging one into another pushes the other aside instead.
	const seq = live.slice()
	const inside = (b: Box) => {
		b.left = clamp(b.left, EDGE, Math.max(EDGE, width - EDGE - b.width))
		b.top = clamp(b.top, EDGE, Math.max(EDGE, height - EDGE - b.height))
	}
	for (const key of seq) inside(box[key])

	for (let pass = 0; pass < 12; pass++) {
		let moved = false
		for (let i = 0; i < seq.length; i++) {
			for (let j = i + 1; j < seq.length; j++) {
				const a = box[seq[i]]
				const b = box[seq[j]]
				const overX = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
				const overY = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
				// A hair of overlap is how boxes touch, not how they collide.
				if (overX <= 0.5 || overY <= 0.5) continue
				const heldA = anchor === seq[i]
				const heldB = anchor === seq[j]
				if (heldA && heldB) continue
				const mover = heldA ? b : heldB ? a : b
				const other = mover === a ? b : a
				if (overY <= overX) {
					const below = mover.top + mover.height / 2 >= other.top + other.height / 2
					mover.top = below ? other.top + other.height : other.top - mover.height
				} else {
					const right = mover.left + mover.width / 2 >= other.left + other.width / 2
					mover.left = right ? other.left + other.width : other.left - mover.width
				}
				inside(mover)
				moved = true
			}
		}
		if (!moved) break
	}

	for (const key of seq) {
		box[key].cx = box[key].left + box[key].width / 2
		box[key].cy = box[key].top + box[key].height / 2
	}

	// Still too tall for the phone: the whole block is drawn smaller and stood
	// in the middle, so the pieces keep their places, nothing overlaps and
	// nothing runs off the screen.
	const tops = seq.map((key) => box[key].top)
	const bottoms = seq.map((key) => box[key].top + box[key].height)
	const blockTop = seq.length ? Math.min(...tops) : 0
	const blockBottom = seq.length ? Math.max(...bottoms) : 0
	const span = blockBottom - blockTop
	const room = height - 2 * EDGE
	const fit = span > room && span > 0 ? Math.max(0.1, room / span) : 1
	const fromMid = (blockTop + blockBottom) / 2
	const toMid = fit < 1 ? height / 2 : fromMid

	for (const key of seq) {
		box[key].cx = width / 2 + (box[key].cx - width / 2) * fit
		box[key].cy = toMid + (box[key].cy - fromMid) * fit
	}

	return { box, fit }
}

export function clamp(value: number, low: number, high: number): number {
	if (high < low) return low
	return Math.max(low, Math.min(high, value))
}

/** Where a piece's box would sit for a given centre, kept inside the phone. */
export function placeAt(item: Item, key: Piece, x: number, y: number, width: number, height: number, measured?: number) {
	const w = boxWidth(item.w, width)
	const h = measured || guessHeight(item, key)
	const left = clamp(x * width - w / 2, EDGE, width - EDGE - w)
	const top = clamp(y * height - item.size * 0.6, EDGE, height - EDGE - h)
	return { x: (left + w / 2) / width, y: (top + item.size * 0.6) / height }
}
