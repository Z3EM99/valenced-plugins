/**
 * A nudge to the screen Discord is drawing.
 *
 * His pieces and his words are read from the saved settings on every draw, but
 * Discord only draws the sign-in screen when it feels like it: after he deletes
 * a piece in the settings and comes back, the screen can still be the one it
 * drew before, piece and all. So the settings say "changed" and the screen that
 * is standing in redraws itself.
 */
const listeners = new Set<() => void>()

export function onRedraw(fn: () => void): () => void {
	listeners.add(fn)
	return () => {
		listeners.delete(fn)
	}
}

export function redraw(): void {
	for (const fn of Array.from(listeners)) {
		try {
			fn()
		} catch {
			// A screen that cannot redraw must not stop the others.
		}
	}
}
