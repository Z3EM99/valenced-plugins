/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The two names the usual snippets expect and this app does not have.
 *
 * `window.webpackChunkdiscord_app` exists on Discord's website, not in the
 * phone app, so a pasted token snippet dies on `push` of undefined. The shim
 * below behaves like the real chunk array: push([[chunkId], modules, runtime])
 * merges what it carries and calls the runtime with a require whose cache is
 * built from Valenced's own module registry, so the snippet walks real modules
 * and finds real exports. Nothing is invented: a module that is not reachable
 * is simply not in the cache.
 *
 * `copy` is a DevTools helper, not part of the app; it writes through
 * Valenced's clipboard module and says so plainly when it cannot.
 *
 * Both are put in place for one run and taken away after it, and anything that
 * was there before is put back exactly as it was.
 */

import { describe } from './capture'

type Any = Record<string, any>

/** Every initialized module Valenced can see, shaped the way webpack's cache is. */
interface CachedModule {
	exports: any
	id?: unknown
	loaded?: boolean
}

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

/** The module cache, built once and reused: modules only get added to it. */
export function moduleCount(): number {
	try {
		return Object.keys(moduleCache()).length
	} catch {
		return 0
	}
}

function noop(): void {}

/**
 * Puts the shims in place and returns the function that takes them away.
 */
export function installShims(): () => void {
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
	webpackRequire.m = {}
	webpackRequire.d = noop
	webpackRequire.r = noop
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
	place(host, 'copy', copy)
	if (win !== host) place(win, 'copy', copy)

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
