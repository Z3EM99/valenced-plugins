/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The ported store keeps its four sections behind an object it reads and writes
 * a section at a time. This adapter gives it that shape over the plugin's JSON
 * storage document, so a save lands on disk as it does in the original.
 *
 * It is written with plain getters and setters rather than a Proxy: a Proxy is
 * built when the file is loaded, and a runtime that does not have Proxy would
 * then fail this plugin at load rather than at use.
 */
import { readPorted, writeSection } from '../bridge'

type Any = Record<string, any>

const SECTIONS = ['accounts', 'enabled', 'presets', 'layouts'] as const

export function createMMKVBackend(_key: string, defaults: Any): Any {
	return { defaults }
}

export function createStorage<T extends Any>(backend: Any): T {
	const storage: Any = {}
	for (const section of SECTIONS) {
		Object.defineProperty(storage, section, {
			configurable: true,
			enumerable: true,
			get() {
				const saved = readPorted() as Any
				return saved[section] ?? backend.defaults?.[section]
			},
			set(value: unknown) {
				writeSection(section, value)
			},
		})
	}
	return storage as T
}

export const wrapSync = <T>(storage: T): T => storage
export const awaitStorage = <T>(storage: T): T => storage
