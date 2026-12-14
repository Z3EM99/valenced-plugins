/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * Two independent switches. Either one can be on with the other off, or both
 * can be on; the only state they refuse is both off, which is why the text
 * reads as on whenever the bubble is off.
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

/** The stored switches, with the text on whenever the bubble is off. */
export function settings(): Settings {
	const stored = (storage?.cache ?? {}) as Partial<Settings>
	const bubble = stored.bubble === true
	const text = stored.text === true || !bubble
	return { bubble, text }
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.(patch, true)
}
