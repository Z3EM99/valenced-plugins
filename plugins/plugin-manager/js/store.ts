/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
export interface Settings {
	/** Check by itself a few seconds after the app starts, and say what is waiting. */
	autoCheck: boolean
	/** Do the reload itself once the updates are on disk. */
	reloadAfterUpdate: boolean
	/** Ask once before that reload. */
	askBeforeReload: boolean
	/** A row that installs a plugin ZIP from the phone. */
	installFile: boolean
	/** A row that removes an installed plugin. */
	removePlugin: boolean
}

export const DEFAULTS: Settings = {
	autoCheck: true,
	reloadAfterUpdate: true,
	askBeforeReload: true,
	installFile: true,
	removePlugin: true,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
