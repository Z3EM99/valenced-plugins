/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	/** Draws the Sent / Seen line at all. */
	enabled: boolean
	/** Adds the moment it was read, after the word Seen. */
	showTime: boolean
	/** A line under every DM message of yours, not only the newest one. */
	everyMessage: boolean
	/** Tells the other person's phone that you read their message. */
	reportReads: boolean
	/** message id -> the moment it was reported read, in ms. */
	receipts: Record<string, number>
	/** message id -> when this phone told the other side it was read. */
	reported: Record<string, number>
}

export const DEFAULTS: Settings = {
	enabled: true,
	showTime: true,
	everyMessage: false,
	reportReads: true,
	receipts: {},
	reported: {},
}

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	const cache = storage?.cache as Partial<Settings> | undefined
	return {
		...DEFAULTS,
		...cache,
		receipts: { ...(cache?.receipts ?? {}) },
		reported: { ...(cache?.reported ?? {}) },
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
