/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The stores and module lookups the ported screen asks for, answered by
 * Valenced: getStore by name, and nothing for a module addressed by its source
 * path, which this build has no registry for.
 */
import { getStore as fluxGetStore, Stores } from '@valenced/discord/flux'
import { useEffect, useState } from 'react'

type Any = Record<string, any>

export function getStore(name: string): Any | undefined {
	// The flux map first: it is what the app itself reads, and it is the only
	// one that is filled on every build.
	try {
		const direct = (Stores as Any)?.[name]
		if (direct) return direct
	} catch {
		// Try the name lookup next.
	}
	try {
		const found = (fluxGetStore as unknown as (store: string) => Any)(name)
		if (found) return found
	} catch {
		// Nothing under that name.
	}
	// The editor asks for the auth store by name; where the flux map has no such
	// store, the signed-in account is still the current user.
	if (name === 'AuthenticationStore') {
		try {
			const user = (Stores as Any)?.UserStore?.getCurrentUser?.()
			const id = typeof user?.id === 'string' ? user.id : undefined
			if (id) return { getId: () => id }
		} catch {
			// No signed-in user to offer.
		}
	}
	return undefined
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
