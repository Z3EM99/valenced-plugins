/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the root of the repository.
 *
 * Starting a plugin without restarting the app.
 *
 * Valenced parses every plugin script at boot, but the client also carries a path that starts a
 * plugin later: runPluginLate in the plugin runtime, the one the app itself uses when a plugin is
 * switched on in its settings. It re-runs preInit, init and start on the registered plugin with
 * the full decorated api, and it tells native to restart that plugin's scope first, so the code
 * that runs is the code on disk.
 *
 * That path refuses a plugin that still carries the "pending reload" flag, which is also the flag
 * the app's Reload banner and its reload prompt read. So the flag is cleared first, and put back
 * if the late start does not work out - in which case the caller falls back to a reload and the
 * app is exactly as it was.
 */
import { AlertActionCreators } from '@valenced/discord/actions'
import { live } from './live'
import { log, noteError } from './log'

type Any = Record<string, any>

/** The key the app uses for its own "a plugin changed, reload" prompt. */
const PENDING_RELOAD_KEY = 'plugins-require-reload'

/** What came of one id. */
export interface LateOutcome {
	/** Ids that are running now, with no reload. */
	late: string[]
	/** Ids that could not be started, with the reason to log and to fall back on. */
	failed: Array<{ id: string; reason: string }>
}

/** The plugin runtime, as the client exposes it to plugins. */
function registry(): Any | null {
	try {
		const hidden = (globalThis as Any)?.valenced?.hidden
		const internal = hidden?.plugins?.internal
		return internal && typeof internal === 'object' ? internal : null
	} catch {
		return null
	}
}

function reasonOf(error: unknown): string {
	const message = (error as Any)?.message ?? error
	return String(message ?? 'unknown error')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 160)
}

/** The plugin's flags, as the runtime holds them. */
function flagsOf(api: Any, plugin: Any): number {
	try {
		return Number(api.getInternalPluginMeta(plugin)?.flags ?? 0)
	} catch {
		return 0
	}
}

/**
 * Writes the plugin's flags both to the runtime's store and to native, the way the runtime's own
 * addPluginFlags does, so the Reload banner and the prompt stop counting this plugin.
 */
function writeFlags(api: Any, plugin: Any, next: number): void {
	const id = plugin?.manifest?.id
	try {
		let settled = next
		try {
			const state = api.flagsToPluginState(next)
			const answer = api.callPluginSystemMethodSync('valenced.plugins.states.update', [
				api.BootSlot,
				id,
				state,
			])
			if (answer && typeof answer === 'object') settled = api.pluginStateToFlags(answer)
		} catch (error) {
			noteError(`late: telling the app the new state of ${id}`, error)
		}
		api.adoptSlotFlags(api.BootSlot, id, settled)
	} catch (error) {
		noteError(`late: writing the state of ${id}`, error)
	}
}

/**
 * Takes the pending-reload flag off, which is what both the banner and the prompt read, and what
 * the late-start path insists on. Returns a function that puts it back.
 */
function clearPending(api: Any, plugin: Any): () => void {
	const pending = Number(api.PluginFlags?.PendingReload ?? 0)
	const before = flagsOf(api, plugin)
	if (!pending || !(before & pending)) return () => {}
	writeFlags(api, plugin, before & ~pending)
	return () => {
		try {
			writeFlags(api, plugin, flagsOf(api, plugin) | pending)
		} catch {
			// Nothing more to do: the reload below fixes the state either way.
		}
	}
}

/** Takes the app's reload prompt down if it is already on screen. */
function dismissPrompt(): void {
	try {
		const actions = live(AlertActionCreators) ?? (AlertActionCreators as Any)
		actions?.dismissAlert?.(PENDING_RELOAD_KEY)
	} catch (error) {
		noteError('late: taking the reload prompt down', error)
	}
}

/** The descriptor native holds for a plugin, which is where the installed script comes from. */
async function descriptor(api: Any, id: string): Promise<Any | null> {
	try {
		const list = await api.callPluginSystemMethod('valenced.plugins.list', [])
		if (!Array.isArray(list)) return null
		return list.find((item: Any) => item?.manifest?.id === id) ?? null
	} catch (error) {
		noteError(`late: reading ${id} back from the store`, error)
		return null
	}
}

/** How many other plugins name this one as a dependency. */
function dependentsOf(api: Any, plugin: Any): number {
	try {
		const list = api.getPluginDependents(plugin)
		return Array.isArray(list) ? list.length : 0
	} catch {
		return 0
	}
}

/**
 * Starts these plugins now, without a reload, and says which ones it managed.
 * Anything it cannot do comes back as a reason, for the caller to fall back on.
 */
export async function makeLive(ids: string[]): Promise<LateOutcome> {
	const outcome: LateOutcome = { late: [], failed: [] }
	const wanted = [...new Set(ids.filter(Boolean))]
	if (!wanted.length) return outcome

	log(`late: asked to start ${wanted.length} plugin(s) without a reload`)

	const api = registry()
	if (!api) {
		for (const id of wanted) {
			outcome.failed.push({ id, reason: 'the plugin runtime is not reachable' })
			log(`late: ${id} not started without a reload: the plugin runtime is not reachable`)
		}
		return outcome
	}

	let defaultsOnly = false
	try {
		defaultsOnly = Boolean(api.isDefaultsOnlyBoot)
	} catch {
		defaultsOnly = false
	}

	for (const id of wanted) {
		try {
			const plugin = api.pList?.get?.(id)
			// The app registers an installed plugin before it reports the install finished, so a
			// missing entry means it is not there to start: fall back rather than claim success.
			if (!plugin) {
				outcome.failed.push({ id, reason: 'it is not registered with the app' })
				continue
			}
			if (defaultsOnly) {
				outcome.failed.push({ id, reason: 'the app booted with default plugins only' })
				continue
			}
			if (!api.isPluginEnabledInActiveSlot(plugin)) {
				outcome.failed.push({ id, reason: 'it is not enabled in the active slot' })
				continue
			}

			const pendingUpdate = Number(api.PluginFlags?.PendingUpdate ?? 0)
			const updating = Boolean(flagsOf(api, plugin) & pendingUpdate)
			const dependents = dependentsOf(api, plugin)
			if (dependents) {
				outcome.failed.push({
					id,
					reason: `${dependents} other plugin(s) depend on it`,
				})
				continue
			}

			// The runtime refuses to start a plugin that is still flagged for a reload.
			const putFlagBack = clearPending(api, plugin)
			let target = plugin

			if (updating) {
				// The registered copy still holds the old script, so it is stopped, dropped, and
				// registered again from the descriptor native now has on disk.
				try {
					await api.stopPlugin(plugin)
					api.unregisterPlugin(plugin, true)
				} catch (error) {
					putFlagBack()
					outcome.failed.push({ id, reason: `the running copy would not stop: ${reasonOf(error)}` })
					continue
				}
				const fresh = await descriptor(api, id)
				if (!fresh) {
					putFlagBack()
					outcome.failed.push({ id, reason: 'the new version could not be read back from the store' })
					continue
				}
				try {
					api.registerExternalPlugin(fresh)
					target = api.pList?.get?.(id)
				} catch (error) {
					putFlagBack()
					outcome.failed.push({ id, reason: `the new version would not register: ${reasonOf(error)}` })
					continue
				}
			}

			if (!target) {
				putFlagBack()
				outcome.failed.push({ id, reason: 'it did not register' })
				continue
			}

			try {
				await api.runPluginLate(target)
			} catch (error) {
				putFlagBack()
				outcome.failed.push({ id, reason: reasonOf(error) })
				continue
			}

			dismissPrompt()
			outcome.late.push(id)
			log(`late: ${id} is running, no reload needed`)
		} catch (error) {
			outcome.failed.push({ id, reason: reasonOf(error) })
		}
	}

	if (outcome.failed.length) {
		for (const item of outcome.failed) log(`late: ${item.id} not started without a reload: ${item.reason}`)
	}
	return outcome
}

/**
 * Every plugin the runtime currently has flagged for a reload - the same set the app's own
 * "Reload to apply changes" banner counts, since both read this flag.
 */
export function pendingReloadIds(): string[] {
	const api = registry()
	if (!api) return []
	const pending = Number(api.PluginFlags?.PendingReload ?? 0)
	const ids: string[] = []
	try {
		for (const [id, plugin] of api.pList ?? []) {
			if (pending && flagsOf(api, plugin) & pending) ids.push(String(id))
		}
	} catch (error) {
		noteError('late: reading the plugins waiting for a reload', error)
	}
	return ids
}

/** Whether a late start can even be attempted here, for the caller to decide what to say. */
export function lateAvailable(): boolean {
	const api = registry()
	return Boolean(api && typeof api.runPluginLate === 'function' && api.pList?.get)
}
