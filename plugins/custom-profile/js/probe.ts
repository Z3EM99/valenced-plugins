/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * What Discord's own build has, written into the Copy log: the pictures it
 * ships for badges, one badge as it really comes from a profile, the actions
 * its shop dispatches, and any module of its that mentions collectibles.
 *
 * None of that can be read from the source of a plugin, so it is asked for at
 * run time and written one fact per line, capped, so the log stays readable on
 * a phone and cannot flood.
 */
import { getAssets } from '@valenced/assets'
import { Stores, onAnyFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator } from '@valenced/modules/finders/filters'
import { onAnyModuleInitialized } from '@valenced/modules/metro'
import { log, noteError } from './log'
import { myId } from './store'

type Any = Record<string, any>

/** Pictures Discord ships for badges, boosts and gifts. */
const BADGE = /badge|nitro|boost|gift|quest/i
/** What a shop action or module is likely to be called. */
const SHOP = /collectible|shop|sku/i
/** Names of a module's exports that would mean it holds collectibles. */
const COLLECTIBLE = /collectible/i

const PER_SECTION = 40
const WIDTH = 110

const seenActions = new Set<string>()
const seenModules = new Set<string>()
const watched: Array<() => void> = []
let scanning = false

const short = (value: unknown, width = WIDTH): string => {
	const text = typeof value === 'string' ? value : String(value)
	return text.length > width ? `${text.slice(0, width)}…` : text
}

/** Keeps a set readable: the first few, then how many were left out. */
function capped(set: Set<string>, limit = PER_SECTION): string[] {
	const all = [...set]
	const shown = all.slice(0, limit)
	return all.length > limit ? [...shown, `…and ${all.length - limit} more`] : shown
}

/**
 * Watches Discord from now on: shop actions as they are dispatched, and the
 * export names of every module that initialises after this point.
 */
export function installProbe(cleanup: (undo: () => void) => void): void {
	try {
		const off = onAnyFluxEventDispatched(payload => {
			try {
				const type = payload?.type
				if (typeof type === 'string' && SHOP.test(type) && seenActions.size < 200) {
					seenActions.add(type)
				}
			} catch {
				// A payload that cannot be read is not worth a crash.
			}
			return payload
		})
		watched.push(typeof off === 'function' ? off : () => {})
		log('probe: watching shop actions')
	} catch (error) {
		noteError('probe: actions', error)
	}

	try {
		const off = onAnyModuleInitialized((id, exports) => {
			try {
				for (const key of Object.keys((exports as Any) ?? {})) {
					if (COLLECTIBLE.test(key) && seenModules.size < 200) {
						seenModules.add(`${key} (module ${id})`)
					}
				}
			} catch {
				// Some exports refuse to be read; skip them.
			}
		})
		watched.push(typeof off === 'function' ? off : () => {})
		log('probe: watching new modules')
	} catch (error) {
		noteError('probe: modules', error)
	}

	cleanup(() => {
		for (const off of watched) {
			try {
				off()
			} catch {
				// Already gone.
			}
		}
		watched.length = 0
	})
}

/** Walks every module Discord already has, looking at export names only. */
function scanModules(): void {
	if (scanning) return
	scanning = true
	try {
		const record = createFilterGenerator((_args, _scope, exports) => {
			try {
				for (const key of Object.keys((exports as Any) ?? {})) {
					if (COLLECTIBLE.test(key) && seenModules.size < 200) {
						seenModules.add(`${key} (already loaded)`)
					}
				}
			} catch {
				// An export that refuses to be read is skipped.
			}
			// Nothing is collected: the filter is only here to visit every module.
			return false
		}) as unknown as () => unknown
		getModules(record() as never, () => {})
		log('probe: scanned loaded modules')
	} catch (error) {
		noteError('probe: scan', error)
	} finally {
		scanning = false
	}
}

/** The badge pictures Discord ships, as name and id. */
function assetLines(): string[] {
	const lines: string[] = []
	try {
		const assets = (getAssets as unknown as () => Any[])() ?? []
		const matches = assets.filter(asset => typeof asset?.name === 'string' && BADGE.test(asset.name))
		lines.push(`assets: ${assets.length} in all, ${matches.length} match`)
		for (const asset of matches.slice(0, PER_SECTION)) {
			lines.push(`  ${short(asset.name, 60)} = ${asset.id}`)
		}
		if (matches.length > PER_SECTION) lines.push(`  …and ${matches.length - PER_SECTION} more`)
	} catch (error) {
		noteError('probe: assets', error)
		lines.push('assets: could not be read')
	}
	return lines
}

/** One badge exactly as a profile returns it, so the shape is known. */
function badgeLines(): string[] {
	const lines: string[] = []
	try {
		const store = (Stores as Any)?.UserProfileStore
		const mine = myId()
		const users = (Stores as Any)?.UserStore
		const candidates: string[] = []
		try {
			const all = users?.getUsers?.()
			if (all && typeof all === 'object') candidates.push(...Object.keys(all).slice(0, 8))
		} catch {
			// No user map on this build.
		}
		if (mine) candidates.push(mine)

		for (const id of candidates) {
			const profile = store?.getUserProfile?.(id)
			const badges = profile?.badges
			if (Array.isArray(badges) && badges.length > 0) {
				lines.push(`one badge from a real profile (${badges.length} on it):`)
				lines.push(`  ${short(JSON.stringify(badges[0]), 240)}`)
				break
			}
		}
		if (lines.length === 0) lines.push('one badge: no profile here carried any')

		const flags = users?.getUser?.(mine)?.publicFlags
		lines.push(`publicFlags on the signed-in account: ${flags ?? 'none'}`)
	} catch (error) {
		noteError('probe: badge', error)
		lines.push('one badge: could not be read')
	}
	return lines
}

/** Everything the probe knows, as the lines Copy log will carry. */
export function probeLines(): string[] {
	scanModules()
	const lines: string[] = []
	lines.push('— probe —')
	lines.push(...assetLines())
	lines.push(...badgeLines())
	lines.push(`shop actions seen: ${seenActions.size}`)
	for (const line of capped(seenActions)) lines.push(`  ${short(line, 90)}`)
	lines.push(`modules naming collectibles: ${seenModules.size}`)
	for (const line of capped(seenModules)) lines.push(`  ${short(line, 90)}`)
	return lines
}

/** Writes the probe into the log, once, without growing it without end. */
export function runProbe(): number {
	let count = 0
	try {
		for (const line of probeLines()) {
			log(line)
			count++
		}
		log(`probe: ${count} lines`)
	} catch (error) {
		noteError('probe', error)
	}
	return count
}
