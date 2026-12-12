import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { idsOf, labelOf, type Section, type Settings } from './layout'
import { resolveSettingId, treeIndex } from './tree'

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
	base: 0,
	ours: 0,
	afterSize: -1,
	afterHas: 'no' as 'yes' | 'no',
	sameInstance: 'no' as 'yes' | 'no',
	sample: '',
	hooked: 'no' as 'yes' | 'no',
	merges: 0,
}

let store: Store | null = null
let base: Set<string> | null = null
let lastWritten: Set<string> | null = null
let hiddenGroups: string[] = []
let hiddenRows: string[] = []
let known: Section[] = []

/** The ids the plugin itself adds to Discord's blocklist. */
export const blocklistIds: string[] = []

/** The same ids, for the write hook (which must not read a stale export). */
const ourIds: string[] = []

/** The blocklist Discord wrote itself, plus everything we hide. */
function merged(): Set<string> | null {
	if (!store?.getState) return null

	const current = store.getState().blocklist
	if (current instanceof Set && current !== lastWritten) base = new Set(current)
	if (!base) base = new Set()

	const next = new Set(base)

	for (const row of hiddenRows) {
		const id = resolveSettingId(row)
		if (id) next.add(id)
	}

	for (const group of hiddenGroups) {
		const mapped = treeIndex.labelToIds.get(group)
		if (mapped && mapped.length > 0) {
			for (const id of mapped) next.add(id)
			continue
		}

		const section = known.find(item => labelOf(item) === group)
		if (section) {
			for (const id of idsOf(section)) next.add(id)
			continue
		}

		const direct = treeIndex.titleToId.get(group)
		if (direct) next.add(direct)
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

	const added = [...next].filter(id => !(base as Set<string>).has(id))
	blocklistIds.length = 0
	blocklistIds.push(...added)
	ourIds.length = 0
	ourIds.push(...added)

	blocklistStatus.ids = next.size
	blocklistStatus.base = base ? base.size : 0
	blocklistStatus.ours = added.length
	blocklistStatus.sample = added.slice(0, 3).join(', ')

	if (same) return true

	lastWritten = next
	try {
		store.setState({ blocklist: next })
		blocklistStatus.state = 'ready'
	} catch {
		blocklistStatus.state = 'failed'
		return false
	}

	// Prove the write landed where the list's selector reads it.
	try {
		const after = store.getState().blocklist
		blocklistStatus.afterSize = after instanceof Set ? after.size : -1
		blocklistStatus.sameInstance = after === next ? 'yes' : 'no'
		const probe = added.slice(0, 3)
		blocklistStatus.afterHas =
			probe.length > 0 && after instanceof Set && probe.every(id => after.has(id))
				? 'yes'
				: 'no'
	} catch {}

	return true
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

/**
 * Discord's own Settings screen rewrites this store on every render: its
 * SettingHookHarness rebuilds the set from each setting's own predicate and
 * deletes anything it considers visible. That is what kept dropping our ids.
 * Wrapping the store's setState puts them back on every write, whichever side
 * made it.
 */
function hookWrites(): void {
	if (!store || typeof store.setState !== 'function') return

	const original = store.setState.bind(store) as (partial: StoreState) => void

	store.setState = (partial: StoreState) => {
		const incoming = partial?.blocklist
		if (incoming instanceof Set && ourIds.length > 0) {
			const merged = new Set(incoming)
			for (const id of ourIds) merged.add(id)
			return original({ ...partial, blocklist: merged })
		}
		return original(partial)
	}

	blocklistStatus.hooked = 'yes'
}

/**
 * Merges our ids into whatever write is being installed, rather than writing
 * again afterwards. One set is installed, so the app's own bookkeeping still
 * runs and there is nothing to fight over; a new Set also gives the list's
 * memo a new key, so the rows are rebuilt with ours in place.
 */
function installMergeHook(): void {
	if (!store || typeof store.setState !== 'function') return

	const original = store.setState.bind(store) as (partial: StoreState) => void
	let writing = false

	store.setState = (partial: StoreState) => {
		if (writing) return original(partial)

		const incoming = partial?.blocklist
		if (!(incoming instanceof Set) || ourIds.length === 0) return original(partial)

		let missing = false
		for (const id of ourIds) {
			if (!incoming.has(id)) {
				missing = true
				break
			}
		}
		if (!missing) return original(partial)

		const merged = new Set(incoming)
		for (const id of ourIds) merged.add(id)

		writing = true
		try {
			blocklistStatus.merges += 1
			return original({ ...partial, blocklist: merged })
		} finally {
			writing = false
		}
	}

	blocklistStatus.hooked = 'yes'
}

/** Reads the store as it is right now, for the Copy log. */
export function probeBlocklist(): { size: number; has: string } {
	try {
		if (!store?.getState) return { size: -1, has: 'no store' }
		const now = store.getState().blocklist
		if (!(now instanceof Set)) return { size: -1, has: 'no set' }
		const probe = blocklistIds.slice(0, 3)
		if (probe.length === 0) return { size: now.size, has: 'nothing of ours' }
		return {
			size: now.size,
			has: probe.every(id => now.has(id)) ? 'yes' : 'no',
		}
	} catch {
		return { size: -1, has: 'error' }
	}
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
		installMergeHook()
		ctx.cleanup(() => {
			store = null
			base = null
			lastWritten = null
		})

		write()
	})
}
