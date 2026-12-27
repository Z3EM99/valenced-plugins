/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * A Discord module by the path it was imported from, the way the community
 * plugins find the screens they patch. Asked synchronously first, then waited
 * for, then by export names in case the path moved on a later build.
 */
import * as discordFinders from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log } from './log'

type Any = Record<string, any>

export function findModule(
	path: string,
	props: string[],
	callback: (mod: Any) => void,
): () => void {
	let done = false
	const unsubs: Array<() => void> = []
	const stop = () => {
		for (const unsub of unsubs.splice(0)) {
			try {
				unsub()
			} catch {
				// An unsubscribe that fails is not worth a line.
			}
		}
	}
	const run = (mod: Any) => {
		const found = mod?.['0'] ?? mod
		if (done || !found) return
		done = true
		Promise.resolve().then(stop)
		try {
			callback(found)
		} catch {
			// The callback reports its own failures.
		}
	}

	try {
		const finders = discordFinders as Any
		const mod = finders.lookupModuleWithImportedPath?.(path)
		const loaded = Array.isArray(mod) ? mod.length > 0 && mod[0] != null : mod != null
		if (loaded) run(mod as Any)
	} catch {
		// Not loaded yet.
	}

	if (!done) {
		try {
			unsubs.push(
				(discordFinders as Any).getModuleWithImportedPath(path, (mod: Any) =>
					run(mod),
				),
			)
		} catch {
			// The path is not registered on this build.
		}
	}

	if (!done && props.length) {
		try {
			unsubs.push(getModules((withProps as Any)(...props), (mod: Any) => run(mod)))
		} catch {
			// Neither way answered.
		}
	}

	return () => {
		done = true
		stop()
	}
}

/** Logs one line the first time a path answers, so the log says what was found. */
export function noteFound(what: string): void {
	log(`${what} found`)
}
