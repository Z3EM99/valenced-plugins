/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * The colours on screen that have to keep up with a drag without a redraw. Each
 * one paints itself straight onto its own view, so the touch handler can move the
 * preview on the same frame it moves the ring.
 */
type Painter = (hex: string) => void

const painters = new Set<Painter>()

/** Registers a painter, and returns the way to take it off again. */
export function onColour(painter: Painter): () => void {
	painters.add(painter)
	return () => {
		painters.delete(painter)
	}
}

/** Paints every registered colour, with no React work anywhere. */
export function paintColour(hex: string): void {
	painters.forEach(painter => {
		try {
			painter(hex)
		} catch {
			// A view that is already gone must not stop the others.
		}
	})
}
