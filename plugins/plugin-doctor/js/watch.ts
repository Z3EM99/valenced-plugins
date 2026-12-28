/*
 * Part of Plugin Doctor, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The watching itself. The plugin system's own functions turn out to be
 * read-only on this build, so the doctor does not depend on them: it also takes
 * the global error handler, both console channels, the plugin system's events,
 * the app's dispatcher, and it runs a failed plugin's script again to catch the
 * throw itself. Every hook is optional and every call is wrapped: if none of
 * them can be taken, the doctor says so in its log and otherwise does nothing.
 */
import { useEffect, useState } from 'react'
import { onAnyFluxEventDispatched } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'
import { append, describe, safeJson, type DoctorState, type Entry } from './log'

declare const valenced: any

let storage: JsonStorage<DoctorState> | null = null
let cache: DoctorState = { entries: [], hooks: 'not started yet' }
let recording = false
const listeners = new Set<() => void>()

function notify(): void {
	for (const listener of listeners) {
		try {
			listener()
		} catch {
			// A screen that cannot redraw is not worth a crash.
		}
	}
}

export function bind(next: JsonStorage<DoctorState> | null): void {
	storage = next
	try {
		const saved = next?.cache as DoctorState | undefined
		cache = {
			entries: Array.isArray(saved?.entries) ? (saved!.entries as Entry[]) : [],
			hooks: typeof saved?.hooks === 'string' ? saved!.hooks : 'not started yet',
		}
	} catch {
		cache = { entries: [], hooks: 'not started yet' }
	}
	notify()
}

export function state(): DoctorState {
	return cache
}

export function useDoctor(): DoctorState {
	const [, redraw] = useState(0)
	useEffect(() => {
		const listener = () => redraw(value => value + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])
	return state()
}

let writeTimer: ReturnType<typeof setTimeout> | null = null

function commit(next: DoctorState, now = false): void {
	cache = next
	notify()
	// A console-heavy start can record many lines; the disk is written once the
	// burst settles rather than on every one. A real failure is written at once,
	// in case the app does not live long enough to write it later.
	if (!now && writeTimer) return
	writeTimer = setTimeout(() => {
		writeTimer = null
		try {
			void storage?.set?.(cache as any)
		} catch {
			// The log stays in memory if it cannot be written.
		}
	}, 400)
}

/* ------------------------------------------------------------- the runtime -- */

function runtime(): any {
	try {
		return typeof valenced !== 'undefined' ? valenced : undefined
	} catch {
		return undefined
	}
}

/** The build's own plugin system, wherever it keeps it. */
function internalModule(): any {
	const r = runtime()
	const candidates = [r?.hidden?.plugins?.internal, r?.plugins?.internal, r?.hidden?.plugins, r?.plugins?.system]
	for (const candidate of candidates) {
		try {
			if (candidate && (typeof candidate === 'object' || typeof candidate === 'function')) return candidate
		} catch {
			// Try the next one.
		}
	}
	return undefined
}

function manifestOf(plugin: any): any {
	try {
		return plugin?.manifest ?? plugin?.meta?.manifest ?? plugin?.iflags?.manifest ?? plugin?.meta ?? undefined
	} catch {
		return undefined
	}
}

function idOf(plugin: any): string {
	try {
		const manifest = manifestOf(plugin)
		const id = manifest?.id ?? plugin?.id ?? plugin?.name
		return typeof id === 'string' && id ? id : 'unknown plugin'
	} catch {
		return 'unknown plugin'
	}
}

function nameOf(plugin: any): string | undefined {
	try {
		const manifest = manifestOf(plugin)
		if (!manifest?.name) return undefined
		const version = typeof manifest.version === 'string' ? manifest.version : undefined
		return version ? `${manifest.name} ${version}` : String(manifest.name)
	} catch {
		return undefined
	}
}

/* ---------------------------------------------------------------- records -- */

function record(plugin: any, error: unknown, phase: string, detail?: string): void {
	if (recording) return
	recording = true
	try {
		const described = error === undefined ? { message: 'no error was reported' } : describe(error)
		const entry: Entry = {
			at: Date.now(),
			id: idOf(plugin),
			name: nameOf(plugin),
			phase,
			message: described.message,
			stack: described.stack,
			detail,
		}
		commit(append(cache, entry), true)
	} catch {
		// Recording is best effort, always.
	} finally {
		recording = false
	}
}

function recordText(id: string, phase: string, message: string, detail?: string): void {
	if (recording) return
	recording = true
	try {
		commit(
			append(cache, {
				at: Date.now(),
				id,
				phase,
				message: message.slice(0, 900),
				detail,
			}),
			!phase.startsWith('printed on console'),
		)
	} catch {
		// Same.
	} finally {
		recording = false
	}
}

/**
 * Runs a plugin's own script again, with a stand-in for the function it calls,
 * so the throw that stopped it happens here where it can be read. This is how
 * the doctor gets the reason for a plugin that failed before the doctor was up.
 */
function reproduce(id: string): { error?: unknown; note: string } {
	const tried: string[] = []
	try {
		const r = runtime()
		const fs = r?.modules?.native?.fs
		const constants = r?.plugins?.constants
		const dir = constants?.pluginDistDirFor?.(id)
		if (!fs?.readFileSync) return { note: `no file system for ${id}` }
		if (typeof dir !== 'string') return { note: `no dist directory for ${id}` }
		const paths = [`${dir}/index.js`, `${dir}index.js`, `${dir}/dist/index.js`, `${dir}/plugin.js`]
		let path: string | undefined
		for (const candidate of paths) {
			try {
				if (fs.existsSync?.(candidate)) {
					path = candidate
					break
				}
			} catch {
				// Try the next shape.
			}
		}
		if (!path) return { note: `no script found; tried ${paths.join(', ')}` }
		tried.push(path)
		const code = fs.readFileSync(path)
		if (typeof code !== 'string' || !code) return { note: `empty script at ${path}` }
		let run: (api: unknown) => unknown
		try {
			run = new Function('plugin', code) as (api: unknown) => unknown
		} catch (error) {
			return { error, note: `could not even parse ${path}` }
		}
		run((config: unknown) => config)
		return { note: `ran ${path} again: it did not throw this time` }
	} catch (error) {
		return { error, note: `ran ${tried[0] ?? 'its script'} again` }
	}
}

function failed(plugin: any): void {
	const id = idOf(plugin)
	if (cache.entries.some(entry => entry.id === id)) return
	const detail = safeJson(plugin)
	const reason = reproduce(id)
	if (reason.error === undefined) {
		record(plugin, undefined, `failed (${reason.note})`, detail)
		return
	}
	record(plugin, reason.error, `failed, script run again (${reason.note})`, detail)
}

/* ------------------------------------------------------------------ hooks -- */

function patch(target: any, key: string, make: (original: (...args: any[]) => any) => any): string {
	try {
		const original = target?.[key]
		if (typeof original !== 'function') return 'missing'
		const wrapped = make(original)
		try {
			target[key] = wrapped
		} catch {
			return 'read-only'
		}
		return target[key] === wrapped ? 'yes' : 'read-only'
	} catch {
		return 'failed'
	}
}

/** Every console call on both error channels, with all of its arguments. */
function hookConsole(cleanup: (handler: () => void) => void, notes: string[]): void {
	for (const channel of ['error', 'warn'] as const) {
		try {
			const original = (console as any)[channel]
			if (typeof original !== 'function') {
				notes.push(`console.${channel}=missing`)
				continue
			}
			;(console as any)[channel] = function (this: any, ...args: any[]) {
				try {
					const text = args
						.map(value => {
							if (typeof value === 'string') return value
							const described = describe(value)
							if (described.stack) return `${described.message}\n${described.stack}`
							return safeJson(value, 1500)
						})
						.join(' ')
					if (text.trim()) recordText(`console.${channel}`, `printed on console.${channel}`, text)
				} catch {
					// Never let the hook break a print.
				}
				return original.apply(this, args as any)
			}
			cleanup(() => {
				;(console as any)[channel] = original
			})
			notes.push(`console.${channel}=yes`)
		} catch {
			notes.push(`console.${channel}=failed`)
		}
	}
}

/** The app's own last resort: anything thrown and not caught ends up here. */
function hookGlobalErrors(cleanup: (handler: () => void) => void, notes: string[]): void {
	try {
		const r = runtime()
		const errorUtils = r?.react?.ReactNative?.ErrorUtils ?? (globalThis as any)?.ErrorUtils
		if (!errorUtils || typeof errorUtils.setGlobalHandler !== 'function') {
			notes.push('errorUtils=missing')
			return
		}
		const previous = typeof errorUtils.getGlobalHandler === 'function' ? errorUtils.getGlobalHandler() : undefined
		errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
			try {
				record({}, error, `global error handler${isFatal ? ' (fatal)' : ''}`)
			} catch {
				// Nothing to do.
			}
			try {
				previous?.(error, isFatal)
			} catch {
				// The previous handler is not ours to fix.
			}
		})
		cleanup(() => {
			try {
				if (previous) errorUtils.setGlobalHandler(previous)
			} catch {
				// Left as it is.
			}
		})
		notes.push('errorUtils=yes')
	} catch {
		notes.push('errorUtils=failed')
	}
}

/** The app's dispatcher, for the plugin state events it carries. */
function hookDispatcher(cleanup: (handler: () => void) => void, notes: string[]): void {
	try {
		if (typeof onAnyFluxEventDispatched !== 'function') {
			notes.push('dispatcher=missing')
			return
		}
		const stop = onAnyFluxEventDispatched((event: any) => {
			try {
				const type = String(event?.type ?? '')
				if (!/plugin/i.test(type)) return
				const payload = safeJson(event, 3000)
				recordText(`dispatcher ${type}`, 'dispatched', `event ${type}`, payload)
			} catch {
				// Nothing to do.
			}
		})
		cleanup(() => {
			try {
				stop?.()
			} catch {
				// Left as it is.
			}
		})
		notes.push('dispatcher=yes')
	} catch {
		notes.push('dispatcher=failed')
	}
}

export function installHooks(cleanup: (handler: () => void) => void): void {
	const notes: string[] = []
	try {
		hookGlobalErrors(cleanup, notes)
		hookConsole(cleanup, notes)
		hookDispatcher(cleanup, notes)

		const internal = internalModule()
		notes.push(`system=${internal ? 'found' : 'not found'}`)

		if (internal) {
			notes.push(
				`report=${patch(internal, 'handlePluginError', original =>
					function (this: any, error: unknown, plugin: any) {
						record(plugin, error, 'reported by the app', safeJson(plugin))
						return original.apply(this, arguments as any)
					},
				)}`,
			)
			for (const [key, phase] of [
				['preInitPlugin', 'loading its script'],
				['initPlugin', 'loading its script'],
				['startPlugin', 'starting'],
			] as const) {
				notes.push(
					`${key}=${patch(internal, key, original =>
						async function (this: any, plugin: any) {
							try {
								return await original.apply(this, arguments as any)
							} catch (error) {
								record(plugin, error, phase, safeJson(plugin))
								throw error
							}
						},
					)}`,
				)
			}

			const emitter = internal.pEmitter
			if (emitter && typeof emitter.on === 'function') {
				const onEvent = (name: string) => (plugin: any) => {
					try {
						const state = {
							status: internal.PluginStatus?.[internal.getPluginStatus?.(plugin)] ?? undefined,
							failed: internal.isPluginFailed?.(plugin),
							errored: internal.isPluginErrored?.(plugin),
							enabled: internal.isPluginEnabled?.(plugin),
							started: internal.isPluginStarted?.(plugin),
						}
						const detail = safeJson({ event: name, state, plugin }, 3500)
						if (state.failed || state.errored) {
							failed(plugin)
							recordText(idOf(plugin), `event ${name}`, 'the plugin is marked failed', detail)
						} else {
							recordText(idOf(plugin), `event ${name}`, `state changed`, detail)
						}
					} catch {
						// Nothing to record.
					}
				}
				const handlers: Array<[string, (plugin: any) => void]> = []
				for (const name of ['statusUpdate', 'stateUpdate', 'metadataUpdate']) {
					try {
						const handler = onEvent(name)
						emitter.on(name, handler)
						handlers.push([name, handler])
					} catch {
						// That event is not offered.
					}
				}
				cleanup(() => {
					for (const [name, handler] of handlers) {
						try {
							emitter.off?.(name, handler)
						} catch {
							// The emitter went away first.
						}
					}
				})
				notes.push(`events=${handlers.length}`)
			} else {
				notes.push('events=no')
			}

			// Anything that failed before this plugin was up.
			const scan = () => {
				try {
					const list = internal.pList
					if (!list?.forEach) return
					list.forEach((plugin: any) => {
						try {
							if (internal.isPluginFailed?.(plugin) || internal.isPluginErrored?.(plugin)) failed(plugin)
						} catch {
							// One plugin that will not answer does not stop the rest.
						}
					})
				} catch {
					// Nothing to scan.
				}
			}
			scan()
			const timer = setTimeout(scan, 4000)
			cleanup(() => clearTimeout(timer))
			notes.push('list=yes')
		}
	} catch (error) {
		notes.push(`failed=${describe(error).message}`)
	}
	commit({ ...cache, hooks: notes.join(' ') })
}
