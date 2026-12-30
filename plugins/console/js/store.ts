/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

export interface Settings {
	/** The Console row in Discord's own settings list. */
	row: boolean
	/** Headers, bodies and responses for the network tab. On unless turned off. */
	details: boolean
}

export const DEFAULTS: Settings = {
	row: true,
	details: true,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	return {
		row: typeof saved.row === 'boolean' ? saved.row : DEFAULTS.row,
		details: typeof saved.details === 'boolean' ? saved.details : DEFAULTS.details,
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

/** Calls back whenever the stored settings change, whoever changed them. */
export function subscribeSettings(listener: () => void): () => void {
	try {
		const unsubscribe = storage?.subscribe?.(() => listener())
		return typeof unsubscribe === 'function' ? unsubscribe : () => {}
	} catch {
		return () => {}
	}
}
