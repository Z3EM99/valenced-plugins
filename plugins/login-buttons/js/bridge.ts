import { RootNavigationRef } from '@valenced/discord/modules/main_tabs_v2'
import { callNativeMethod, callNativeMethodSync } from '@valenced/modules/native'
import { log, noteError } from './log'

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
 * A plugin's own settings screen, from the loader's registry.
 *
 * This is the same place Valenced's Plugins list reads it: `pList`, the map of
 * id to plugin the loader fills as it registers every plugin, bundled or
 * installed. A plugin's component and its api are resolved when the loader
 * prepares it, which happens before it starts, so the started flag is reported
 * but never used to refuse: Valenced refuses because its route needs a running
 * plugin, while a component drawn here only needs the component.
 */
export type SettingsLookup =
	| {
			state: 'ok'
			Component: any
			api: any
			started: boolean | undefined
			size: number
			name: string
	  }
	| {
			state: 'no-settings'
			started: boolean | undefined
			size: number
			name: string
	  }
	| { state: 'missing'; size: number }
	| { state: 'no-registry' }

function startedFlag(internal: any, plugin: any): boolean | undefined {
	try {
		return typeof internal?.isPluginStarted === 'function'
			? Boolean(internal.isPluginStarted(plugin))
			: undefined
	} catch (error) {
		noteError('isPluginStarted', error)
		return undefined
	}
}

export function pluginSettings(hidden: any, id: string): SettingsLookup {
	let internal: any
	try {
		internal = hidden?.plugins?.internal
	} catch (error) {
		noteError('registry', error)
		return { state: 'no-registry' }
	}

	const list = internal?.pList
	if (!list || typeof list.get !== 'function')
		return { state: 'no-registry' }

	const size = typeof list.size === 'number' ? list.size : -1

	let plugin = list.get(id)
	if (!plugin && typeof list.values === 'function') {
		// The native list and the registry should agree on the id; if they ever
		// do not, the manifest is the one thing both sides carry.
		for (const entry of list.values()) {
			if (entry?.manifest?.id === id) {
				plugin = entry
				break
			}
		}
	}

	if (!plugin) return { state: 'missing', size }

	const started = startedFlag(internal, plugin)
	if (typeof plugin.SettingsComponent !== 'function')
		return {
			state: 'no-settings',
			started,
			size,
			name: plugin.manifest?.name ?? id,
		}

	return {
		state: 'ok',
		Component: plugin.SettingsComponent,
		api: plugin.api,
		started,
		size,
		name: plugin.manifest?.name ?? id,
	}
}

/** The lookup as one log line, so a device log says which case it hit. */
export function describeSettings(lookup: SettingsLookup, id: string): string {
	if (lookup.state === 'no-registry')
		return `settings lookup ${id}: registry=unavailable`
	if (lookup.state === 'missing')
		return `settings lookup ${id}: registry=${lookup.size} found=no`
	if (lookup.state === 'no-settings')
		return `settings lookup ${id}: registry=${lookup.size} found=yes started=${lookup.started} component=no`
	return `settings lookup ${id}: registry=${lookup.size} found=yes started=${lookup.started} component=yes`
}

/**
 * Catches Valenced's own request to open a plugin's settings page.
 *
 * Its options sheet, and the Plugins page itself, open a plugin's settings by
 * navigating the root navigator to the plugin's id. That route is registered in
 * the settings stack, which does not exist before sign-in, so the request is
 * dropped in silence. While the panel is open, this takes that call instead and
 * answers whether it was ours; every other route goes through untouched.
 *
 * The navigation object is patched, and so is the accessor that hands it out,
 * because the app may create a fresh one: either way the request is seen.
 */
let routeHandler: ((id: string) => boolean) | null = null

function patchNavigation(navigation: any): void {
	if (!navigation || typeof navigation.navigate !== 'function') return
	if (navigation.__loginButtonsPatched) return

	const original = navigation.navigate.bind(navigation)
	navigation.navigate = (...args: any[]) => {
		const name = args[0]
		if (typeof name === 'string' && routeHandler) {
			try {
				if (routeHandler(name)) return undefined
			} catch (error) {
				noteError('route hook', error)
			}
		}
		return original(...args)
	}
	navigation.__loginButtonsPatched = true
}

export function hookPluginRoutes(handler: (id: string) => boolean): () => void {
	routeHandler = handler

	const holder = RootNavigationRef as any
	let patched = false

	try {
		const navigation = holder?.getRootNavigationRef?.()
		patchNavigation(navigation)
		patched = Boolean(navigation?.__loginButtonsPatched)
	} catch (error) {
		noteError('route hook', error)
	}

	try {
		if (typeof holder?.getRootNavigationRef === 'function' && !holder.__loginButtonsAccessor) {
			const original = holder.getRootNavigationRef.bind(holder)
			holder.getRootNavigationRef = () => {
				const navigation = original()
				patchNavigation(navigation)
				return navigation
			}
			holder.__loginButtonsAccessor = true
		}
	} catch (error) {
		noteError('route hook accessor', error)
	}

	log(
		patched
			? 'root navigation patched, plugin routes will be caught'
			: 'root navigation not patchable; plugin routes will not be caught',
	)

	return () => {
		routeHandler = null
	}
}
