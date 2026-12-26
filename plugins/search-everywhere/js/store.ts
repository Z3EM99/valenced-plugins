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
	/** Servers left out of every search, by id. */
	blockedServers: string[]
	/** DMs and group DMs left out of every search, by channel id. */
	blockedDms: string[]
}

export const DEFAULTS: Settings = {
	servers: true,
	dms: true,
	blockedServers: [],
	blockedDms: [],
}

function ids(value: unknown): string[] {
	if (!Array.isArray(value)) return []
	const kept: string[] = []
	for (const item of value) {
		if (typeof item === 'string' && item && !kept.includes(item)) kept.push(item)
	}
	return kept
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
		blockedServers: ids(saved.blockedServers),
		blockedDms: ids(saved.blockedDms),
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

/** Leaves one server out of every search, or puts it back. */
export function blockServer(id: string, blocked: boolean): void {
	const now = settings().blockedServers
	const next = blocked ? ids([...now, id]) : now.filter(kept => kept !== id)
	update({ blockedServers: next })
}

/** Leaves one DM out of every search, or puts it back. */
export function blockDm(id: string, blocked: boolean): void {
	const now = settings().blockedDms
	const next = blocked ? ids([...now, id]) : now.filter(kept => kept !== id)
	update({ blockedDms: next })
}
