/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The ported store keeps its four sections behind a proxy and writes them the
 * moment it sets one. This adapter gives it that shape over the plugin's JSON
 * storage document, so a save lands on disk as it does in the original.
 */
import { readPorted, writeSection } from '../bridge'

type Any = Record<string, any>

export function createMMKVBackend(_key: string, defaults: Any): Any {
	return { defaults }
}

export function createStorage<T extends Any>(backend: Any): T {
	return new Proxy({} as T, {
		get(_target, prop) {
			const section = readPorted() as Any
			return section[prop as string] ?? backend.defaults?.[prop as string]
		},
		set(_target, prop, value) {
			writeSection(prop as string, value)
			return true
		},
		has(_target, prop) {
			return (prop as string) in (readPorted() as Any)
		},
		ownKeys() {
			return Object.keys(readPorted() as Any)
		},
		getOwnPropertyDescriptor(_target, prop) {
			return {
				configurable: true,
				enumerable: true,
				value: (readPorted() as Any)[prop as string],
			}
		},
	})
}

export const wrapSync = <T>(storage: T): T => storage
export const awaitStorage = <T>(storage: T): T => storage
