/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * Two switches, and exactly one of them is ever on: the colour goes either on
 * the bubble or on the text. Turning one off turns the other on, and turning
 * one on turns the other off, in the same write.
 */
export interface Settings {
	bubble: boolean
	text: boolean
}

export const DEFAULTS: Settings = {
	bubble: false,
	text: true,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: any): void {
	storage = next
}

/** The stored pair, forced back to exactly one target. */
export function settings(): Settings {
	const stored = (storage?.cache ?? {}) as Partial<Settings>
	if (stored.bubble === true && stored.text !== true) {
		return { bubble: true, text: false }
	}
	if (stored.text === true && stored.bubble !== true) {
		return { bubble: false, text: true }
	}
	if (stored.bubble === true && stored.text === true) {
		// Never both: the bubble wins, so the state stays one of the two.
		return { bubble: true, text: false }
	}
	// Never neither: with nothing stored, the text is the target.
	return { bubble: false, text: true }
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Writes both switches at once, so the page shows the pair immediately. */
export function setTarget(target: 'bubble' | 'text'): void {
	const next: Settings =
		target === 'bubble'
			? { bubble: true, text: false }
			: { bubble: false, text: true }
	void storage?.set?.(next, true)
}
