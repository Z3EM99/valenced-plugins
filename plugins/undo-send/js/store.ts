/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

/** Where the quick on/off control sits, or that it is not shown at all. */
export type Placement = 'header' | 'bar' | 'off'

export interface Settings {
	/** The chip after a send. Off means nothing appears, and nothing is armed. */
	chip: boolean
	/** How many seconds the chip stays, and how long the undo is possible. */
	window: number
	/** Where the on/off control sits in the chat. */
	placement: Placement
	/** The chats where the control was switched off. Every other chat holds. */
	quiet: string[]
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
	// The control in the chat starts hidden: it appears only once he picks a place
	// for it on this page. The holding itself works out of the box, as before.
	placement: 'off',
	quiet: [],
}

/** Whether a value is one of the three places the control can sit. */
export function isPlacement(value: unknown): value is Placement {
	return value === 'header' || value === 'bar' || value === 'off'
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
		placement: isPlacement(saved.placement) ? saved.placement : DEFAULTS.placement,
		quiet: Array.isArray(saved.quiet)
			? saved.quiet.filter((id): id is string => typeof id === 'string')
			: [],
	}
}

/** Whether a chat is one the control left holding. Every chat is, to begin with. */
export function holdingIn(channelId: string): boolean {
	if (!channelId) return true
	return !settings().quiet.includes(channelId)
}

/** Turns the control over for one chat, and leaves every other chat alone. */
export function toggleChannel(channelId: string): void {
	if (!channelId) return
	const quiet = settings().quiet
	const next = quiet.includes(channelId)
		? quiet.filter(id => id !== channelId)
		: [...quiet, channelId]
	update({ quiet: next })
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
