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
export const storageStatus = {
	loaded: 'no' as 'yes' | 'no',
	lastWrite: 'none',
	writes: 0,
}

/** Writes run one after another, so an older save can never land last. */
let queue: Promise<unknown> = Promise.resolve()

/** Waits for every queued save to reach the disk. */
export function flushWrites(): Promise<unknown> {
	return queue
}

export function readSettings(): Settings {
	const cached = store?.cache
	return { ...DefaultSettings, ...(cached ?? {}) }
}

export function writeSettings(next: Settings): void {
	setLiveSettings(next)
	refreshSnapshot(next)
	syncBlocklist(next, lastSeen.sections)

	const snapshot: Settings = {
		...next,
		hiddenGroups: [...(next.hiddenGroups ?? [])],
		hiddenRows: [...(next.hiddenRows ?? [])],
		shownRows: [...(next.shownRows ?? [])],
		groups: [...(next.groups ?? [])],
		rows: { ...(next.rows ?? {}) },
	}

	// Wait for the stored layout before the first write, then write in order and
	// read the result back: an intermittent save is a race, not a bad value.
	queue = queue
		.then(async () => {
			const target = store
			if (!target) {
				storageStatus.lastWrite = 'no store'
				return
			}

			if (!target.cache && target.get) await target.get()
			await Promise.resolve(target.set(snapshot, true))
			storageStatus.writes += 1

			const back = target.cache as Settings | undefined
			const ok =
				!!back &&
				JSON.stringify(back.groups ?? []) === JSON.stringify(snapshot.groups ?? []) &&
				JSON.stringify(back.rows ?? {}) === JSON.stringify(snapshot.rows ?? {})
			storageStatus.lastWrite = ok ? 'saved' : 'mismatch'
		})
		.catch(error => {
			storageStatus.lastWrite = `failed: ${String(error).slice(0, 60)}`
		})

	notify()
	askDiscordToRebuild()
}
