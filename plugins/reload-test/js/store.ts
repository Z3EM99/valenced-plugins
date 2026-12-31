/*
 * Part of Reload Test, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The one real setting: the accent this plugin's own page is drawn in.
 *
 * It is read once, when the plugin starts, and kept here. Changing the setting writes the new
 * value to storage but does NOT change this copy: that is the point of the test, the page keeps
 * the old accent until the app is reloaded and the plugin starts again.
 */
import { log } from './log'

export interface Settings {
	/** Draw this page in the green accent instead of the amber one. */
	greenAccent: boolean
}

export const DEFAULTS: Settings = {
	greenAccent: false,
}

/** The accent as it was when the plugin started. */
export let accent: string = '#e0a34a'

/** The stored settings, kept from start. */
let storage: any = null

/** Keeps the app's storage handle, and reads the accent the plugin will draw with. */
export function bind(next: any): void {
	storage = next
	accent = read().greenAccent ? '#3fbf7f' : '#e0a34a'
	log(`store: the accent for this run is ${read().greenAccent ? 'green' : 'amber'}`)
}

export function settings(): Settings {
	try {
		const cache = storage?.cache ?? storage?.get?.() ?? null
		return { ...DEFAULTS, ...(cache ?? {}) }
	} catch {
		return { ...DEFAULTS }
	}
}

const read = settings

/** Writes a change to storage. The page keeps drawing the accent it read at start. */
export function update(patch: Partial<Settings>): void {
	try {
		void storage?.set?.({ ...settings(), ...patch }, true)
		log(`store: saved ${JSON.stringify(patch)} - it applies after the reload`)
	} catch {
		// Nothing to save to.
	}
}

/** Redraws the page when the stored settings change, so the switch itself moves. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}
