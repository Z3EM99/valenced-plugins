/** The settings, held where every page and the updater can read them. */

import { DefaultSettings, type Settings } from './settings'

let current: Settings = DefaultSettings
let save: (next: Settings) => void = () => {}
let load: Promise<void> = Promise.resolve()
let error = ''
let startError = ''
const listeners = new Set<() => void>()

function notify() {
	for (const listener of listeners) listener()
}

export function initStore(loaded: Promise<Settings>, persist: (next: Settings) => void) {
	error = ''
	current = DefaultSettings
	load = Promise.resolve(loaded)
		.then(value => {
			if (!value || typeof value !== 'object') throw new Error('no settings returned')
			current = { ...DefaultSettings, ...value }
			save = persist
			notify()
		})
		.catch(() => {
			reportStorageError('Could not load saved settings. No changes were written.')
		})
}

export const settingsReady = () => load
export const getSettings = () => current
export const getStorageError = () => error
export const getStartError = () => startError

export function setStartError(message: string) {
	startError = message
}


export function reportStorageError(message: string) {
	error = message
	current = { ...current }
	notify()
}

export function updateSettings(patch: Partial<Settings>) {
	void load.then(() => {
		if (error.includes('Could not load')) return
		const next = { ...current, ...patch }
		if (JSON.stringify(next) === JSON.stringify(current)) return
		current = next
		save(next)
		notify()
	})
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
