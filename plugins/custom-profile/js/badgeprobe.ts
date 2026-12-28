/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Read-only: what Discord's own badge directory holds for the Orbs line, so the
 * Void badge can be added with its real picture rather than a drawn one. It
 * reads, writes nothing, registers nothing, and prints one block into the log.
 */
import { getStore } from './adapters/common'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { myId } from './store'

type Any = Record<string, any>

const MATCH = /void|orb|apex/i
let probed = false

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Every url an entry or one of its tiers carries, with the field it came from */
function urlsOf(entry: Any): string {
	const parts: string[] = []
	for (const key of Object.keys(entry ?? {})) {
		const value = entry[key]
		if (typeof value === 'string' && value.startsWith('https://')) parts.push(`${key}=${value}`)
	}
	return parts.join(' | ')
}

function describe(entry: Any): string {
	const id = text(entry?.badge_id) || text(entry?.id) || text(entry?.badgeId)
	const name = text(entry?.name) || text(entry?.label)
	const description = text(entry?.description)
	const head = `id=${id || '?'} | name=${name || '?'} | desc=${description || '-'} | ${urlsOf(entry) || 'no urls'}`
	const tiers: Any[] = Array.isArray(entry?.tiers) ? entry.tiers : []
	if (!tiers.length) return head
	const lines = tiers.slice(0, 16).map((tier, index) => {
		const tierName = text(tier?.name) || text(tier?.label) || text(tier?.description) || `#${index}`
		return `  tier ${index} ${tierName} | ${urlsOf(tier) || 'no urls'}`
	})
	return [head, ...lines].join('\n')
}

/**
 * Writes the directory's Orbs and Void entries into the log. Nothing is
 * registered and nothing is drawn: this only reports what Discord carries.
 */
export function probeBadges(force = false): void {
	if (probed && !force) return
	try {
		const store = getStore('BadgeDirectoryStore')
		if (!store) {
			if (force) log('badge probe: no BadgeDirectoryStore on this build')
			return
		}
		let entries: Any[] | undefined
		for (const read of ['getBadges', 'getBadgeDirectory', 'getAllBadges']) {
			try {
				const value = store[read]?.(myId())
				if (Array.isArray(value)) {
					entries = value
					break
				}
			} catch {
				// The next accessor.
			}
		}
		if (!entries) {
			const raw = store.badges ?? store.directory ?? store.catalog
			if (raw instanceof Map) entries = [...raw.values()]
			else if (raw && typeof raw === 'object') entries = Object.values(raw)
		}
		if (!entries?.length) {
			if (force) log('badge probe: the directory answered nothing')
			return
		}
		probed = true
		log(`— badge directory probe — ${entries.length} entries`)
		// The first of them, by name and id, with their tiers: enough to see what our badges are matched against
		for (const entry of entries.slice(0, 20)) {
			const id = entry?.badge_id ?? entry?.id ?? entry?.badgeId ?? '?'
			const name = text(entry?.name) || text(entry?.label) || '?'
			const tiers: Any[] = Array.isArray(entry?.tiers) ? entry.tiers : []
			const tierNames = tiers.map(tier => text(tier?.name) || text(tier?.label)).filter(Boolean).join(', ')
			log(`badge probe: ${name} | id=${String(id)} | ${urlsOf(entry) || 'no urls'}${tierNames ? ` | tiers: ${tierNames}` : ''}`)
		}
	} catch (error) {
		noteError('badge probe', error)
	}
}

let probedActions = false

/** The source of a function, or an empty string when this runtime hands out no source for it. */
function sourceOf(fn: unknown): string {
	try {
		if (typeof fn !== 'function') return ''
		const text = Function.prototype.toString.call(fn)
		return text && text !== '[bytecode]' && text !== 'function () { [native code] }' ? text : ''
	} catch {
		return ''
	}
}

const USERS_ME = /users\/@me|\/users\/\$\{|['"`]\/users\/['"`]/i
const USERNAME = /username/i
const WRITES = /patch|put\(|post\(|fetch\(|rest|request/i
const NAMED = /user/i
const NAMED_VERB = /update|save|patch|edit|change|modify|set[A-Z]/

/**
 * Read-only: the functions on this build that send an account change, found by what their source does rather than by
 * the name the guard guessed. It reads every module's exports, reports the ones whose source touches the current user's
 * own record, and prints the whole export list of each so the action can be named from the log.
 */
export function probeAccountActions(force = false): void {
	if (probedActions && !force) return
	probedActions = true
	const bySource: string[] = []
	const byName: string[] = []
	let modules = 0
	let functions = 0
	let readable = 0
	try {
		getModules(
			withProps(),
			(exports: any) => {
				try {
					if (!exports || typeof exports !== 'object') return
					modules++
					const keys = Object.keys(exports)
					const list = () => keys.slice(0, 24).join(', ')
					for (const key of keys) {
						const value = exports[key]
						if (typeof value !== 'function') continue
						functions++
						const source = sourceOf(value)
						if (source) readable++
						const flat = source.replace(/\s+/g, ' ')
						const touchesMe = source ? USERS_ME.test(source) : false
						const carriesUsername = source ? USERNAME.test(source) && WRITES.test(source) : false
						if (touchesMe || carriesUsername) {
							bySource.push(
								`module [${list()}] -> ${key}${touchesMe ? ' (users/@me)' : ' (username + write)'}: ${flat.slice(0, 150)}`,
							)
							continue
						}
						if (NAMED.test(key) && NAMED_VERB.test(key)) {
							byName.push(`module [${list()}] -> ${key}${flat ? `: ${flat.slice(0, 90)}` : ''}`)
						}
					}
				} catch {
					// One module that cannot be read says nothing about the rest.
				}
			},
			{ max: 12000 },
		)
	} catch (error) {
		noteError('account action probe', error)
	}
	// The finder answers after an event loop, so the block is written a moment later
	setTimeout(() => {
		try {
			log(`— account action probe — ${modules} modules, ${functions} functions, ${readable} with readable source`)
			for (const line of bySource.slice(0, 20)) log(`account action probe: ${line}`)
			if (!bySource.length) log('account action probe: no function source mentions the current user')
			for (const line of byName.slice(0, 15)) log(`account action probe name: ${line}`)
			if (!byName.length) log('account action probe: no function named for a user update either')
		} catch (error) {
			noteError('account action probe', error)
		}
	}, 600)
}
