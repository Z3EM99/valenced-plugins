/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
export interface Settings {
	enabled: boolean
}

export const DEFAULTS: Settings = {
	enabled: true,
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

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
