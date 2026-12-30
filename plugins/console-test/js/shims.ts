/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The names the usual snippets expect and this app does not have.
 *
 * Discord's website is a webpack bundle, so the snippets people paste assume
 * webpack's chunk array and the helpers that come with a browser DevTools
 * console. The phone app has neither. Everything below is built on Valenced's
 * own module registry, put in place for one run and taken away after it, with
 * anything that was there before put back exactly as it was.
 *
 * Nothing is invented: a module Valenced cannot see is not in the cache, so a
 * search for it finds nothing rather than a stub that lies.
 */

import { describe } from './capture'

type Any = Record<string, any>

interface CachedModule {
	exports: any
	id?: unknown
	loaded?: boolean
}

/** Every initialized module Valenced can see, shaped the way webpack's cache is. */
let cachedModules: Record<string, CachedModule> | null = null

function moduleCache(): Record<string, CachedModule> {
	if (cachedModules) return cachedModules
	const cache: Record<string, CachedModule> = {}
	try {
		const finders = (valenced as unknown as Any)?.modules?.finders
		const filters = finders?.filters
		if (typeof finders?.lookupModules === 'function' && typeof filters?.createFilterGenerator === 'function') {
			const scopes = filters.FilterScopes
			const make = filters.createFilterGenerator(
				() => true,
				() => 'console.all',
				scopes?.Initialized ?? scopes?.All,
			)
			const filter = make()
			let count = 0
			for (const [exports, id] of finders.lookupModules(filter)) {
				if (exports == null) continue
				cache[String(id)] = { exports, id, loaded: true }
				if (++count >= 5000) break
			}
		}
	} catch {}
	cachedModules = cache
	return cache
}

/** How many modules the registry walk found. */
export function moduleCount(): number {
	try {
		return Object.keys(moduleCache()).length
	} catch {
		return 0
	}
}

function noop(): void {}

/** Every module the registry walk can see. */
export function moduleValues(): any[] {
	return values()
}

function values(): any[] {
	const cache = moduleCache()
	const out: any[] = []
	for (const key of Object.keys(cache)) out.push(cache[key].exports)
	return out
}

function matches(exports: any, names: string[]): boolean {
	if (exports == null) return false
	const type = typeof exports
	if (type !== 'object' && type !== 'function') return false
	try {
		for (const name of names) {
			if (!(name in exports)) return false
		}
		return true
	} catch {
		return false
	}
}

function test(filter: unknown, exports: any): boolean {
	if (typeof filter !== 'function') return false
	try {
		return !!(filter as (value: any) => boolean)(exports)
	} catch {
		return false
	}
}

/**
 * Puts every shim in place and returns the function that takes them away.
 */
export function installShims(extras?: Record<string, any>): () => void {
	const host = globalThis as Any
	const win = host.window && typeof host.window === 'object' ? (host.window as Any) : host

	const saved: Array<[Any, string, boolean, any]> = []
	const place = (target: Any, key: string, value: any) => {
		let had = false
		let before: any
		try {
			had = Object.prototype.hasOwnProperty.call(target, key)
			before = target[key]
		} catch {}
		saved.push([target, key, had, before])
		try {
			target[key] = value
		} catch {}
	}

	const cache = moduleCache()

	const webpackRequire: Any = (id: unknown) => {
		const entry = cache[String(id)]
		if (!entry) throw new Error(`Module ${String(id)} is not reachable from the Console.`)
		return entry.exports
	}
	webpackRequire.c = cache
	webpackRequire.m = cache
	webpackRequire.d = noop
	webpackRequire.r = noop
	webpackRequire.e = () => Promise.resolve()
	webpackRequire.p = ''
	webpackRequire.o = (object: Any, key: string) =>
		object != null && Object.prototype.hasOwnProperty.call(object, key)
	webpackRequire.n = (module: Any) =>
		module && module.__esModule ? () => module.default : () => module

	const chunk: Any = []
	// Discord's real chunk array returns the require from push, which is why
	// `webpackChunkdiscord_app.push([[Date()], 0, r => r]).c` is the usual
	// snippet: the same object the callback receives, with the cache on it.
	chunk.push = function (...items: any[]) {
		Array.prototype.push.apply(chunk, items)
		for (const item of items) {
			if (!Array.isArray(item)) continue
			const modules = item[1]
			if (modules && typeof modules === 'object') {
				for (const key of Object.keys(modules)) {
					try {
						cache[key] = { exports: modules[key], id: key, loaded: true }
					} catch {}
				}
			}
			const runtime = item[2]
			if (typeof runtime === 'function') runtime(webpackRequire)
		}
		return webpackRequire
	}

	place(win, 'webpackChunkdiscord_app', chunk)
	if (win !== host) place(host, 'webpackChunkdiscord_app', chunk)

	/** The first module whose exports carry all of these names. */
	const findByProps = (...names: string[]) => values().find(exports => matches(exports, names))

	/** Every module whose exports carry all of these names. */
	const findByPropsAll = (...names: string[]) => values().filter(exports => matches(exports, names))

	/** A Flux store by its name, the way a snippet asks for one. */
	const getStore = (name: string) => {
		try {
			const store = (valenced as unknown as Any)?.discord?.flux?.Stores?.[name]
			if (store) return store
		} catch {}
		return values().find(exports => {
			try {
				return typeof exports?.getName === 'function' && exports.getName() === name
			} catch {
				return false
			}
		})
	}

	const findByStoreName = (name: string) => getStore(name)

	const find = (filter: unknown) => values().find(exports => test(filter, exports))
	const findAll = (filter: unknown) => values().filter(exports => test(filter, exports))

	/** Waits for a module to turn up, and gives up rather than hanging the box. */
	const waitFor = (filter: unknown, options?: Any) => {
		const asked = typeof options === 'number' ? options : Number(options?.timeout)
		const limit = Math.max(100, Math.min(Number.isFinite(asked) && asked > 0 ? asked : 5000, 15000))
		const started = Date.now()
		return new Promise((resolve, reject) => {
			const look = () => {
				const found = find(filter)
				if (found !== undefined) {
					resolve(found)
					return
				}
				if (Date.now() - started >= limit) {
					reject(new Error(`waitFor: nothing matched within ${limit} ms.`))
					return
				}
				try {
					setTimeout(look, 50)
				} catch {
					reject(new Error('waitFor: timers are not available.'))
				}
			}
			look()
		})
	}

	/** A module by id, or undefined: the quiet form of require(id). */
	const getModule = (id: unknown) => cache[String(id)]?.exports

	const copy = (value: unknown) => {
		let clipboard: Any
		try {
			clipboard = (valenced as unknown as Any)?.externals?.ReactNativeClipboard?.Clipboard
		} catch {
			clipboard = undefined
		}
		if (!clipboard || typeof clipboard.setString !== 'function') {
			throw new Error('copy: the clipboard is not available on this build.')
		}
		const text = typeof value === 'string' ? value : describe(value)
		clipboard.setString(text)
		return text
	}

	for (const [name, value] of Object.entries({
		...(extras ?? {}),
		findByProps,
		findByPropsAll,
		findByStoreName,
		getStore,
		find,
		findAll,
		waitFor,
		getModule,
		copy,
	})) {
		place(host, name, value)
		if (win !== host) place(win, name, value)
	}

	return () => {
		for (let index = saved.length - 1; index >= 0; index--) {
			const [target, key, had, before] = saved[index]
			try {
				if (had) target[key] = before
				else delete target[key]
			} catch {}
		}
	}
}
