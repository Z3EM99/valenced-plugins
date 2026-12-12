import { DefaultSettings, type Settings } from './layout'
import { syncBlocklist } from './blocklist'
import { lastSeen, refreshSnapshot } from './patch'
import { askDiscordToRebuild } from './refresh'
import { notify, setLiveSettings } from './state'

/**
 * One place to save the layout, so the plugin page and the editor opened from
 * Discord's own Settings both go through the same steps: share the copy, rebuild
 * the patch with it, tell Discord's blocklist, save, redraw, ask for a refresh.
 */
interface Store {
	cache?: Settings
	set: (value: Settings, replace?: boolean) => unknown
}

let store: Store | null = null

export function setStore(next: Store): void {
	store = next
}

export function readSettings(): Settings {
	const cached = store?.cache
	return { ...DefaultSettings, ...(cached ?? {}) }
}

export function writeSettings(next: Settings): void {
	setLiveSettings(next)
	refreshSnapshot(next)
	syncBlocklist(next, lastSeen.sections)

	try {
		void store?.set({ ...next }, true)
	} catch {}

	notify()
	askDiscordToRebuild()
}
