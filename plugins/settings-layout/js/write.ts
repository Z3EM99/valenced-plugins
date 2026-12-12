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
	loaded?: boolean
	set: (value: Settings, replace?: boolean) => unknown
	get?: () => Promise<unknown>
	subscribe?: (
		listener: (update: unknown, mode?: number) => void,
	) => (() => void) | void
}

let store: Store | null = null

export function setStore(next: Store): void {
	store = next

	// The stored layout is read from disk after the plugin starts, so anything
	// captured before that holds defaults. Read it again once it is there, and
	// again whenever the file changes underneath us.
	const sync = () => {
		try {
			if (!store?.loaded && !store?.cache) return
			const settings = readSettings()
			storageStatus.loaded = 'yes'
			setLiveSettings(settings)
			refreshSnapshot(settings)
			notify()
		} catch {}
	}

	try {
		void store?.get?.().then(sync)
	} catch {}

	try {
		store?.subscribe?.(() => sync())
	} catch {}
}

/** What the Copy log reports about the stored layout. */
export const storageStatus = { loaded: 'no' as 'yes' | 'no' }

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
