/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The two switches he set: servers, DMs, or both at once.
 */
import { scopesFrom } from './results'
import type { Scopes } from './results'

export interface Settings {
	/** Ask every server he is in. */
	servers: boolean
	/** Ask every DM and group DM. */
	dms: boolean
}

export const DEFAULTS: Settings = {
	servers: true,
	dms: true,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	return {
		servers: typeof saved.servers === 'boolean' ? saved.servers : DEFAULTS.servers,
		dms: typeof saved.dms === 'boolean' ? saved.dms : DEFAULTS.dms,
	}
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Which places a search covers right now. */
export function scopes(): Scopes {
	return scopesFrom(settings())
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
