/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

/** The three week starts the page offers. */
export type WeekStart = 'sat' | 'sun' | 'mon'

export interface Settings {
	/** The calendar button beside the chat's name. */
	headerButton: boolean
	/** Which day the week starts on. */
	weekStart: WeekStart
}

export const DEFAULTS: Settings = {
	headerButton: true,
	// Egypt's week starts on Saturday; the other two are a tap away.
	weekStart: 'sat',
}

const WEEK_STARTS: WeekStart[] = ['sat', 'sun', 'mon']

function isWeekStart(value: unknown): value is WeekStart {
	return WEEK_STARTS.includes(value as WeekStart)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	return {
		headerButton:
			typeof saved.headerButton === 'boolean'
				? saved.headerButton
				: DEFAULTS.headerButton,
		weekStart: isWeekStart(saved.weekStart) ? saved.weekStart : DEFAULTS.weekStart,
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
