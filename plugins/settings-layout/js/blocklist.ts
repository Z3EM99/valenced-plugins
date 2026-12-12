import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { idsOf, labelOf, type Section, type Settings } from './layout'

/**
 * Discord decides which Settings rows exist by asking one store for a
 * blocklist, and the list it draws is memoised on that blocklist plus the tree.
 * Nothing in our own hidden set reaches that memo, so the plugin merges its
 * hidden rows into the blocklist and hands Discord a new set each time the
 * hidden set changes. A new set is a new memo key, so the rows are rebuilt.
 */

const STORE_PATH = 'modules/settings/native/renderer/stores/SettingBlocklistStore.tsx'

interface StoreState {
	blocklist?: Set<string>
}

interface Store {
	getState?: () => StoreState
	setState?: (partial: StoreState) => void
	subscribe?: (listener: (state: StoreState) => void) => () => void
}

/** What the Copy log reports about this link. */
export const blocklistStatus = {
	state: 'not found' as 'not found' | 'ready' | 'failed',
	ids: 0,
}

let store: Store | null = null
let base: Set<string> | null = null
let lastWritten: Set<string> | null = null
let hiddenGroups: string[] = []
let hiddenRows: string[] = []
let known: Section[] = []

/** The blocklist Discord wrote itself, plus everything we hide. */
function merged(): Set<string> | null {
	if (!store?.getState) return null

	const current = store.getState().blocklist
	if (current instanceof Set && current !== lastWritten) base = new Set(current)
	if (!base) base = new Set()

	const next = new Set(base)
	for (const id of hiddenRows) next.add(id)

	for (const group of hiddenGroups) {
		const section = known.find(item => labelOf(item) === group)
		if (section) for (const id of idsOf(section)) next.add(id)
	}

	return next
}

function write(): boolean {
	if (!store?.getState || !store.setState) {
		blocklistStatus.state = 'not found'
		return false
	}

	const next = merged()
	if (!next) return false

	const current = store.getState().blocklist
	const same =
		current === lastWritten &&
		current instanceof Set &&
		current.size === next.size &&
		[...next].every(id => current.has(id))

	blocklistStatus.ids = next.size
	if (same) return true

	lastWritten = next
	try {
		store.setState({ blocklist: next })
		blocklistStatus.state = 'ready'
		return true
	} catch {
		blocklistStatus.state = 'failed'
		return false
	}
}

/**
 * Recomputes the blocklist from the plugin's settings. Safe to call on every
 * save: it only writes when the hidden set actually differs.
 */
export function syncBlocklist(settings: Settings, sections?: Section[]): boolean {
	hiddenGroups = settings.hiddenGroups ?? []
	hiddenRows = (settings.hiddenRows ?? []).map(row => row.id).filter(Boolean)
	if (sections && sections.length > 0) known = sections

	return write()
}

/** Finds Discord's blocklist store and keeps our hidden rows in it. */
export function installBlocklist(ctx: {
	cleanup: (fn: () => void) => void
	get: () => Settings
}): void {
	getModuleWithImportedPath(STORE_PATH, (mod: unknown) => {
		const holder = mod as { default?: Store } & Store
		store = (holder?.default ?? holder) as Store

		if (!store?.getState || !store?.setState) {
			blocklistStatus.state = 'not found'
			return
		}

		blocklistStatus.state = 'ready'
		ctx.cleanup(() => {
			store = null
			base = null
			lastWritten = null
		})

		// If Discord writes its own blocklist later, merge ours back in once.
		try {
			const stop = store.subscribe?.(state => {
				if (state.blocklist instanceof Set && state.blocklist !== lastWritten) {
					base = new Set(state.blocklist)
					write()
				}
			})
			if (typeof stop === 'function') ctx.cleanup(stop)
		} catch {}

		write()
	})
}
