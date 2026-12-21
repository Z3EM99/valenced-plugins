import { callNativeMethod, callNativeMethodSync } from '@valenced/modules/native'
import { noteError } from './log'

/**
 * The plugin system's bridge calls, unwrapped.
 *
 * Valenced answers every `valenced.plugins.*` call with a second envelope of
 * `{ result }` or `{ error }` inside the bridge's own, so a plain call returns
 * that inner object. These helpers peel it off and turn a refusal into a
 * thrown error carrying the code the plugin system used.
 */

function unwrap(value: any): any {
	if (value && typeof value === 'object') {
		const inner = value as any
		if (inner.error) {
			const payload = inner.error
			const error: any = new Error(
				payload?.message ?? payload?.code ?? 'The plugin system refused the call',
			)
			error.code = payload?.code
			throw error
		}
		if ('result' in inner) return inner.result
	}
	return value
}

function callSync(name: string, args: any[] = []): any {
	return unwrap((callNativeMethodSync as any)(name, args))
}

async function callAsync(name: string, args: any[] = []): Promise<any> {
	return unwrap(await (callNativeMethod as any)(name, args))
}

export interface PluginRow {
	id: string
	name: string
	version: string
	author: string
	internal: boolean
	essential: boolean
	/** On until the user turns it off, when it has no saved state of its own. */
	defaultOn: boolean
	enabled: boolean
}

function authorOf(author: any): string {
	if (typeof author === 'string') return author.split(' <')[0] ?? author
	const name = author?.name
	return typeof name === 'string' ? name : ''
}

/** Everything installed, with the state of the slot this boot runs on. */
export function readPlugins(): PluginRow[] {
	const list = callSync('valenced.plugins.list')
	const slots = callSync('valenced.plugins.states.getSlots') ?? {}
	const states = callSync('valenced.plugins.states.read') ?? {}

	// The user's chosen slot, which is the one Valenced's own page reads and writes.
	const slotId = slots?.active ?? slots?.oneShot
	const slot = (slotId && states?.[slotId]) || {}

	const rows: PluginRow[] = []
	for (const entry of Array.isArray(list) ? list : []) {
		const manifest = entry?.manifest ?? {}
		if (!manifest.id) continue

		// Only plugins the user has touched have a saved entry. The rest follow the
		// loader's own rule: essential is always on, and a default-on plugin stays on
		// until the user says otherwise. Reading the entry alone undercounts them.
		const saved = slot?.[manifest.id]
		const essential = Boolean(entry.essential)
		const defaultOn = Boolean(entry.enabledByDefault) || essential

		rows.push({
			id: manifest.id,
			name: manifest.name ?? manifest.id,
			version: String(manifest.version ?? ''),
			author: authorOf(manifest.author),
			internal: Boolean(entry.internal),
			essential,
			defaultOn,
			enabled: saved ? Boolean(saved.enabled) : defaultOn,
		})
	}

	rows.sort((a, b) => {
		if (a.internal !== b.internal) return a.internal ? 1 : -1
		return a.name.localeCompare(b.name)
	})
	return rows
}

export function setPluginEnabled(id: string, enabled: boolean): Promise<any> {
	return callAsync('valenced.plugins.setEnabled', [id, enabled, true])
}

export function uninstallPlugin(id: string): Promise<any> {
	return callAsync('valenced.plugins.uninstall', [id])
}

/** The slot the loader uses for a defaults-only boot, meaning Recovery Mode. */
export function defaultsOnlySlot(): string | undefined {
	try {
		return callSync('valenced.plugins.getConstants')?.defaultsOnlySlot
	} catch (error) {
		noteError('getConstants', error)
		return undefined
	}
}

/**
 * Asks the next boot to run with the built-in plugins only.
 *
 * The hidden API is the tidy way and is only there when Developer Mode is on.
 * Without it the same flag goes over the bridge directly, which is what the
 * hidden helper does underneath.
 */
export function requestRecovery(hidden: any): 'hidden' | 'bridge' {
	if (typeof hidden?.plugins?.internal?.requestNextBootDefaultsOnly === 'function') {
		hidden.plugins.internal.requestNextBootDefaultsOnly()
		return 'hidden'
	}

	const slot = defaultsOnlySlot()
	if (!slot) throw new Error('the loader did not name a defaults-only slot')
	callSync('valenced.plugins.states.setActiveSlot', [slot, true])
	return 'bridge'
}

/**
 * A plugin as the loader holds it, for its settings screen.
 *
 * The registry lives behind the hidden API, so it is there only when Developer
 * Mode is on; without it the panel falls back to naming where the settings are.
 * A plugin that is not running is left out, the same way Valenced's own
 * settings row refuses to open one.
 */
export function registryPlugin(hidden: any, id: string): any | undefined {
	try {
		const internal = hidden?.plugins?.internal
		const plugin = internal?.pList?.get?.(id)
		if (!plugin) return undefined
		if (typeof internal?.isPluginStarted === 'function' && !internal.isPluginStarted(plugin))
			return undefined
		return plugin
	} catch (error) {
		noteError('registry', error)
		return undefined
	}
}
