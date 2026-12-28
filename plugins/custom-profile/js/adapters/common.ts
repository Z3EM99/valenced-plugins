/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The stores and module lookups the ported screen asks for, answered by
 * Valenced: getStore by name, and nothing for a module addressed by its source
 * path, which this build has no registry for.
 */
import { getStore as fluxGetStore } from '@valenced/discord/flux'
import { useEffect, useState } from 'react'

type Any = Record<string, any>

export function getStore(name: string): Any | undefined {
	try {
		return (fluxGetStore as unknown as (store: string) => Any)(name) ?? undefined
	} catch {
		return undefined
	}
}

export function moduleAt<T>(_path: string): T | undefined {
	return undefined
}

function useStateFromStores<T>(stores: Any[], getter: () => T): T {
	const [value, setValue] = useState<T>(getter)
	useEffect(() => {
		const read = () => setValue(getter())
		read()
		const unsubscribes: Array<() => void> = []
		for (const store of stores) {
			if (!store) continue
			try {
				store.addChangeListener(read)
				unsubscribes.push(() => {
					try {
						store.removeChangeListener(read)
					} catch {
						// The store went away first.
					}
				})
			} catch {
				// A store that cannot be listened to is read once.
			}
		}
		return () => unsubscribes.forEach(off => off())
	}, stores)
	return value
}

export const FluxUtils = { useStateFromStores }
