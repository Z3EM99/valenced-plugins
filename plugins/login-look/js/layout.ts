/**
 * Where each piece ends up on the screen.
 *
 * The user sets a centre and a size for each piece; this turns that into a
 * place to draw it, and makes sure of three things on the way: a piece never
 * sits outside the phone, two pieces never sit on each other, and when the
 * whole arrangement is too tall for the screen it is drawn smaller as a block
 * rather than spilling off the bottom.
 *
 * Heights come from the pieces themselves, measured after they are drawn, so a
 * heading that wraps to three lines is three lines tall here too.
 */

import type { Item, Layout, Piece } from './store'

/** How far from the phone's edge a piece's box may sit. */
export const EDGE = 16
/** The least clear space left between two pieces. Wide enough that the
 *  editor's frames, which sit 7 outside each box, still show a gap. */
export const GAP = 22
/** How far the editor's frame sticks out past a piece's box. */
export const FRAME = 7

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
	if (key === 'logo') return item.size * 0.765625
	if (key === 'register' || key === 'login') return item.size * 3.4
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
 * others move around it. With no anchor the pieces are pushed down from the
 * top, so growing one never buries the ones below it.
 */
export function resolveLayout(
	layout: Layout,
	width: number,
	height: number,
	measured: Record<string, number> = {},
	anchor?: Piece | null,
): Placed {
	const live = ORDER.filter((key) => layout[key]?.visible !== false)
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

	// Down the screen, in the order the pieces are drawn.
	const seq = live.slice().sort((a, b) => box[a].top - box[b].top || ORDER.indexOf(a) - ORDER.indexOf(b))
	const held = anchor && seq.indexOf(anchor)

	if (held !== false && held >= 0) {
		for (let i = held + 1; i < seq.length; i++) {
			const above = box[seq[i - 1]]
			const here = box[seq[i]]
			here.top = Math.max(here.top, above.top + above.height + GAP)
		}
		for (let i = held - 1; i >= 0; i--) {
			const below = box[seq[i + 1]]
			const here = box[seq[i]]
			here.top = Math.min(here.top, below.top - GAP - here.height)
		}
	} else {
		for (let i = 1; i < seq.length; i++) {
			const above = box[seq[i - 1]]
			const here = box[seq[i]]
			here.top = Math.max(here.top, above.top + above.height + GAP)
		}
	}

	// Nothing hangs off the bottom: the whole run moves up as far as it can.
	const first = box[seq[0]]
	const last = box[seq[seq.length - 1]]
	if (last) {
		const over = last.top + last.height - (height - EDGE)
		if (over > 0) {
			const room = Math.max(0, first.top - EDGE)
			const shift = Math.min(over, room)
			for (const key of seq) box[key].top -= shift
		}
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
