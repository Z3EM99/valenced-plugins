/**
 * The live settings, plus a way for a page to hear about a change.
 *
 * Screens read through {@link getSettings} and subscribe with {@link subscribe},
 * so a change made on one page shows on the others without a re-render of the
 * whole plugin.
 */

import { DefaultSettings, type Settings } from './settings'

let current: Settings = DefaultSettings
let save: (next: Settings) => void = () => {}

const listeners = new Set<() => void>()

export function initStore(get: () => Settings, set: (next: Settings) => void) {
	current = get()
	save = set
}

export function getSettings(): Settings {
	return current
}

/** Applies a change, saves it and tells every open page. */
export function updateSettings(patch: Partial<Settings>) {
	current = { ...current, ...patch }
	save(current)
	for (const listener of listeners) {
		try {
			listener()
		} catch {}
	}
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
