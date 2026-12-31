/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
export interface Settings {
	/** The Check for updates button at the top of the plugins list. */
	button: boolean
	/** The number of updates drawn on that button. */
	count: boolean
	/** Check on its own the first time the plugins list opens. */
	checkOnOpen: boolean
	/** Do the reload itself once the updates are on disk. */
	reloadAfterUpdate: boolean
	/** Ask once before that reload. */
	askBeforeReload: boolean
	/** A row that installs a plugin ZIP from the phone. */
	installFile: boolean
	/** A row that removes an installed plugin. */
	removePlugin: boolean
	/** Writes every settings page the app has into the log, one line each. */
	registryDump: boolean
}

export const DEFAULTS: Settings = {
	button: true,
	count: true,
	checkOnOpen: false,
	reloadAfterUpdate: true,
	askBeforeReload: true,
	installFile: true,
	removePlugin: true,
	registryDump: false,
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
