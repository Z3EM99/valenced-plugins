/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	/** Everything on or off. */
	enabled: boolean
	/** The line under the name in a DM header. */
	header: boolean
	/** The thin line above the message bar. */
	strip: boolean
	/** The line under each name in the DM list. */
	list: boolean
	/** The row on a user's profile. */
	profile: boolean
	/** The green dot beside an online contact. */
	dot: boolean
	/** How many days a recorded time is kept. */
	days: number
	/** user id -> the last moment this phone saw them online, in ms. */
	history: Record<string, number>
}

export const DEFAULTS: Settings = {
	enabled: true,
	header: true,
	strip: true,
	list: true,
	profile: true,
	dot: true,
	days: 30,
	history: {},
}

export const DAY_CHOICES = [7, 30, 90, 365]

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	const cache = storage?.cache as Partial<Settings> | undefined
	return {
		...DEFAULTS,
		...cache,
		history: { ...(cache?.history ?? {}) },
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
