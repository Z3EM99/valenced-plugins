/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

export interface Settings {
	/** The chip after a send. Off means nothing appears, and nothing is armed. */
	chip: boolean
	/** How many seconds the chip stays, and how long the undo is possible. */
	window: number
}

/**
 * The window lengths the settings page offers as taps. A wheel of seconds would
 * be one more thing to learn, and typing a number on a phone keyboard is worse
 * than a tap, so the common lengths are one press each; anything else he can
 * type under Custom.
 */
export const WINDOWS = [2, 3, 5, 8, 10, 15, 20, 30] as const

/** The shortest and longest window the plugin will take, typed or tapped. */
export const MIN_WINDOW = 2
export const MAX_WINDOW = 60

export const DEFAULTS: Settings = {
	chip: true,
	// Long enough to catch the message he did not mean to send, short enough
	// that it is gone before he has moved on to reading the reply.
	window: 5,
}

/** Whether a number is a window this plugin will run with. */
export function isWindow(value: unknown): value is number {
	return (
		typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= MIN_WINDOW &&
		value <= MAX_WINDOW
	)
}

/** Whether a window is one of the taps rather than a typed one. */
export function isPreset(value: number): boolean {
	return WINDOWS.includes(value as (typeof WINDOWS)[number])
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	return {
		chip: typeof saved.chip === 'boolean' ? saved.chip : DEFAULTS.chip,
		window: isWindow(saved.window) ? saved.window : DEFAULTS.window,
	}
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
