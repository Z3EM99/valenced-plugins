/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * Two independent switches: the role colour can go on the bubble, on the text,
 * or on both. The one state that is not allowed is both off, so switching the
 * last one off switches the other on in the same write.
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

/** The stored pair, forced back to at least one target. */
export function settings(): Settings {
	const stored = (storage?.cache ?? {}) as Partial<Settings>
	const bubble = stored.bubble === true
	const text = stored.text === true
	if (!bubble && !text) return { ...DEFAULTS }
	return { bubble, text }
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Flips one switch, and keeps the other on if this was the last one on. */
export function toggle(which: 'bubble' | 'text', value: boolean): void {
	const next: Settings = { ...settings(), [which]: value }
	if (!next.bubble && !next.text) {
		if (which === 'bubble') next.text = true
		else next.bubble = true
	}
	void storage?.set?.(next, true)
}
