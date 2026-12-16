/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	/** One switch per row in the profile menu. */
	picture: boolean
	banner: boolean
	bannerColor: boolean
	primaryTheme: boolean
	accentTheme: boolean
}

export const DEFAULTS: Settings = {
	picture: true,
	banner: true,
	bannerColor: true,
	primaryTheme: true,
	accentTheme: true,
}

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	const cache = storage?.cache as Partial<Settings> | undefined
	return { ...DEFAULTS, ...cache }
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
