/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	enabled: boolean
	/** Open the full-size avatar. */
	avatar: boolean
	/** Open the full-size banner. */
	banner: boolean
	/** Copy the numeric user id. */
	id: boolean
	/** Copy the discord.com/users link. */
	link: boolean
}

export const DEFAULTS: Settings = {
	enabled: true,
	avatar: true,
	banner: true,
	id: true,
	link: true,
}

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	return { ...DEFAULTS, ...(storage?.cache as Partial<Settings> | undefined) }
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
