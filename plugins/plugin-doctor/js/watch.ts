/*
 * Part of Plugin Doctor, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The watching itself. It looks for the plugin system this build actually has,
 * and hangs three small things off it: the function that reports a plugin
 * error, the functions that load and start a plugin, and the event that says a
 * plugin's state changed. Every one of them is optional and every call is
 * wrapped: if none of them can be found, the doctor says so in its log and
 * otherwise does nothing.
 */
import { useEffect, useState } from 'react'
import type { JsonStorage } from '@valenced/json-storage'
import { append, describe, type DoctorState, type Entry } from './log'

declare const valenced: any

let storage: JsonStorage<DoctorState> | null = null
let cache: DoctorState = { entries: [], hooks: 'not started yet' }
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

function commit(next: DoctorState): void {
	cache = next
	try {
		void storage?.set?.(next as any)
	} catch {
		// The log stays in memory if it cannot be written.
	}
	notify()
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
	return plugin?.manifest ?? plugin?.meta?.manifest ?? plugin?.iflags?.manifest ?? undefined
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
		return manifest.version ? `${manifest.name} ${manifest.version}` : String(manifest.name)
	} catch {
		return undefined
	}
}

/* ---------------------------------------------------------------- records -- */

function record(plugin: any, error: unknown, phase: string): void {
	try {
		const described = error === undefined ? { message: 'no error was reported' } : describe(error)
		const entry: Entry = {
			at: Date.now(),
			id: idOf(plugin),
			name: nameOf(plugin),
			phase,
			message: described.message,
			stack: described.stack,
		}
		commit(append(cache, entry))
	} catch {
		// Recording is best effort, always.
	}
}

/**
 * Runs a plugin's own script again, with a stand-in for the function it calls,
 * so the throw that stopped it happens here where it can be read. This is how
 * the doctor gets the reason for a plugin that failed before the doctor was up.
 */
function reproduce(id: string): unknown {
	try {
		const r = runtime()
		const fs = r?.modules?.native?.fs
		const constants = r?.plugins?.constants
		const dir = constants?.pluginDistDirFor?.(id)
		if (!fs?.readFileSync || typeof dir !== 'string') return undefined
		const paths = [`${dir}/index.js`, `${dir}index.js`, `${dir}/dist/index.js`]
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
		if (!path) return undefined
		const code = fs.readFileSync(path)
		if (typeof code !== 'string' || !code) return undefined
		const run = new Function('plugin', code)
		run((config: unknown) => config)
		return undefined
	} catch (error) {
		return error
	}
}

function failed(plugin: any): void {
	const id = idOf(plugin)
	if (cache.entries.some(entry => entry.id === id)) return
	const reason = reproduce(id)
	record(plugin, reason, reason === undefined ? 'failed, no reason reported' : 'failed, script run again')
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

export function installHooks(cleanup: (handler: () => void) => void): void {
	const notes: string[] = []
	try {
		const internal = internalModule()
		notes.push(`system=${internal ? 'found' : 'not found'}`)

		if (internal) {
			notes.push(
				`report=${patch(internal, 'handlePluginError', original =>
					function (this: any, error: unknown, plugin: any) {
						record(plugin, error, 'reported by the app')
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
								record(plugin, error, phase)
								throw error
							}
						},
					)}`,
				)
			}

			const emitter = internal.pEmitter
			if (emitter && typeof emitter.on === 'function') {
				const onStatus = (plugin: any) => {
					try {
						if (internal.isPluginFailed?.(plugin) || internal.isPluginErrored?.(plugin)) failed(plugin)
					} catch {
						// Nothing to record.
					}
				}
				try {
					emitter.on('statusUpdate', onStatus)
					cleanup(() => {
						try {
							emitter.off?.('statusUpdate', onStatus)
						} catch {
							// The emitter went away first.
						}
					})
					notes.push('events=yes')
				} catch {
					notes.push('events=no')
				}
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

		// The app prints what it caught; keep any line that names a plugin.
		try {
			const original = console.error
			console.error = function (this: any, ...args: any[]) {
				try {
					const text = args
						.map(value => (typeof value === 'string' ? value : (value?.message ?? String(value))))
						.join(' ')
					if (/plugin/i.test(text)) {
						record({}, text.slice(0, 4000), 'printed by the app')
					}
				} catch {
					// Never let the hook break a print.
				}
				return original.apply(this, args as any)
			}
			cleanup(() => {
				console.error = original
			})
			notes.push('console=yes')
		} catch {
			notes.push('console=no')
		}
	} catch (error) {
		notes.push(`failed=${describe(error).message}`)
	}
	commit({ ...cache, hooks: notes.join(' ') })
}
