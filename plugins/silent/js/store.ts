/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
export interface Settings {
	edit: boolean
	leave: boolean
	typing: boolean
	mentions: boolean
	messages: boolean
	call: boolean
	quick: boolean
	/** Which end of the chat bar the quick button sits on. */
	side: 'left' | 'right'
}

export const DEFAULTS: Settings = {
	edit: true,
	leave: true,
	typing: true,
	mentions: true,
	messages: true,
	call: true,
	quick: false,
	side: 'left',
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: any): void {
	storage = next
}

export function settings(): Settings {
	return { ...DEFAULTS, ...(storage?.cache ?? {}) }
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Runs the listener whenever the stored settings change. */
export function subscribe(listener: () => void): void {
	storage?.subscribe?.(() => listener())
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
