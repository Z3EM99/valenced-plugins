/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * Two paired switches and one of its own. The role colour goes on the bubble,
 * on the text, or both; at least one of those two is always on, which is why
 * the text reads as on whenever the bubble is off. The third switch moves the
 * text out of the bubble's own text view altogether.
 */
export interface Settings {
	bubble: boolean
	text: boolean
	outside: boolean
}

export const DEFAULTS: Settings = {
	bubble: false,
	text: true,
	outside: false,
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
	return { bubble, text, outside: stored.outside === true }
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.(patch, true)
}
