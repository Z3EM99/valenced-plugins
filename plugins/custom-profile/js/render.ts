/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * How the saved profile reaches the screen: the places Discord asks for a
 * user, a profile, an avatar link or an account's age are wrapped, and only
 * the signed-in account is answered with the custom profile. Everything else
 * is passed through untouched.
 *
 * Each wrapper is installed by hand rather than through a patcher, so that a
 * module Discord has renamed is a logged miss and not a broken plugin: the
 * original function stays in place and the app behaves as if the plugin were
 * off. Copy log says which of them attached.
 */
import { createElement } from 'react'
import { Dimensions, PixelRatio, StyleSheet, View } from 'react-native'
import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule, lookupModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { dataToProfile, projectToProfile, signedInId } from './bridge'
import { accountData, isSavedHere, layoutOf, saveLayout } from './ported/store'
import { badgeTypeId, setBadgeLayout, setManagedBadges, startBadgeManagement } from './ported/badges'
import { hasAnyCustomData } from './ported/data'
import { log, noteError } from './log'
import { effectNameOf, fontNameOf, visibleStyleColours } from './fontShapes'
import { BADGES, BOOST_ICONS, BOOST_LABELS, GIFT_IDS, GIFT_TIER_NAMES, NITRO_LEVELS, SPECIAL_BADGES, TIERED_BADGES, VOID_TIER_ART, VOID_TIERS, getDecorationUrl } from './ported/data'
import {
	bumpVersion,
	dataVersion,
	hasAnything,
	myId,
	settings,
	type Profile,
} from './store'

type Any = Record<string, any>

/** Clones, one per source object, so React sees the same object while nothing changed. */
const userCache = new WeakMap<object, { version: number; fake: Any }>()
const profileCache = new WeakMap<object, { version: number; fake: Any }>()

let healedAt = 0
/**
 * The look being drawn, read from the plugin's own document every time: a user record refetched from the server, a
 * reload, or a fresh start all leave the saved record where it is, so the drawing does not depend on a projection that
 * may not have run yet.
 */
function profileNow(): Profile | null {
	try {
		const id = signedInId()
		if (id && isSavedHere(id)) {
			const data = accountData(id)
			if (hasAnyCustomData(data)) return dataToProfile(data)
		}
		let { enabled, profile } = settings()
		if ((!enabled || !hasAnything(profile)) && Date.now() - healedAt > 2000) {
			// A start that read the document before it was loaded drew nothing and saved that: the record is projected
			// again here, once every couple of seconds at most, so a look that is in the document is drawn
			healedAt = Date.now()
			try {
				projectToProfile()
			} catch {
				// The next draw asks again.
			}
			const again = settings()
			enabled = again.enabled
			profile = again.profile
		}
		if (!enabled || !hasAnything(profile)) return null
		return profile
	} catch {
		return null
	}
}

/** A copy of a Discord record with some own properties replaced. */
function withOverrides(source: Any, overrides: Any): Any {
	const clone = Object.create(Object.getPrototypeOf(source))
	for (const key of Reflect.ownKeys(source)) {
		if (key in overrides) continue
		const descriptor = Object.getOwnPropertyDescriptor(source, key)
		if (!descriptor) continue
		try {
			Object.defineProperty(clone, key, descriptor)
		} catch {
			// A property that cannot be copied keeps its value on the original.
		}
	}
	for (const [key, value] of Object.entries(overrides)) {
		try {
			Object.defineProperty(clone, key, {
				value,
				writable: true,
				configurable: true,
				enumerable: true,
			})
		} catch {
			// Ignore a single property rather than lose the whole profile.
		}
	}
	return clone
}

function findStore(name: string, props: string[]): Any | undefined {
	try {
		const fromStores = (Stores as Any)?.[name]
		if (fromStores && typeof fromStores === 'object') return fromStores
	} catch {
		// Stores can be missing on some builds; fall through to a search.
	}
	try {
		return lookupModule(withProps(...props))[0] as Any | undefined
	} catch (error) {
		noteError(`find ${name}`, error)
		return undefined
	}
}

/** Wraps one method on a module, keeping the original for cleanup. */
function wrap(module: Any, key: string, build: (original: Any) => Any, where: string): (() => void) | null {
	try {
		const original = module?.[key]
		if (typeof original !== 'function') {
			log(`${where}: ${key} is not a function, skipped`)
			return null
		}
		module[key] = build(original)
		log(`${where}: ${key} wrapped`)
		return () => {
			try {
				module[key] = original
			} catch {
				// Nothing to do if the module went away.
			}
		}
	} catch (error) {
		noteError(`wrap ${where}.${key}`, error)
		return null
	}
}

/**
 * One pass over every module, for the ones a prop filter cannot see: a hook or a component exported as a module's
 * default, a helper nested under one, or a class found by its name. Returns where each was found, and which key on it.
 */
/**
 * Every module the registry has, synchronously. The callback form of getModules answers after an event loop, so a scan
 * that used it read nothing and returned before a single module arrived: that is why the surfaces block counted zero
 * modules and why the badge hook and the element creator were never found on his phone.
 */
function walkAll(visit: (exports: Any) => boolean | void): number {
	let looked = 0
	const see = (exports: Any) => {
		looked++
		// The surfaces block is collected once, in the first walk that sees modules: every pass after it costs the
		// whole registry for nothing
		if (surfacesSaid || surfacesWalked) return
		collectSurfaces(exports)
	}
	try {
		const gen = (lookupModules as Any)?.(withProps()) as any
		if (gen && typeof gen[Symbol.iterator] === 'function') {
			for (const entry of gen) {
				const exports = Array.isArray(entry) ? entry[0] : entry
				try {
					see(exports)
					if (visit(exports) === false) break
				} catch {
					// One module that cannot be read says nothing about the rest.
				}
			}
			surfacesWalked = true
			return looked
		}
	} catch (error) {
		noteError('walk modules', error)
	}
	// Last resort: the callback form, which answers later than this returns
	try {
		getModules(withProps(), (exports: Any) => { try { see(exports); visit(exports) } catch { } }, { max: 12000 })
	} catch (error) {
		noteError('walk modules (callback)', error)
	}
	return looked
}

/** The ring he wears, answered in one place so every surface that asks gets the same one */
let lastRing: { sku: string; asset: string } | undefined
let announcedRing = ''
const askedSaid = new Set<string>()
const drawnSaid = new Set<string>()
/** Said once: which element had its own decoration record replaced by his */
let recordSaid = false

type Ring = { sku: string; asset: string; url: string; source: { uri: string } }

/**
 * The picture for a decoration, from the one address form the cdn answers: the preset path with a sized webp. The
 * media/v1/collectibles-shop path this used to build is gone from the cdn and answers NoSuchKey.
 */
function ringFor(asset: string): Ring {
	const url = getDecorationUrl(asset, asset.startsWith('a_'), 128)
	return { sku: asset, asset, url, source: { uri: url } }
}

/**
 * What he is wearing right now, or nothing. Worked out on every call rather than remembered as a failure: a record
 * written in two steps (the sku first, the asset next) keeps the picture it had until the asset arrives, and a
 * decoration that is not known yet is never answered as "no decoration" for the rest of the session.
 */
function ringFrom(profile: Profile | null | undefined): Ring | undefined {
	const sku = textOf(profile?.cosmetics?.decoration)
	const hash = textOf(profile?.cosmetics?.decorationHash)
	let ring: Ring | undefined
	if (hash) {
		lastRing = { sku: sku ?? '', asset: hash }
		ring = ringFor(hash)
	} else if (sku && lastRing && lastRing.sku === sku) {
		ring = ringFor(lastRing.asset)
	} else if (sku) {
		lastRing = { sku, asset: sku }
		ring = ringFor(sku)
	}
	// The first draw that knows the ring asks every surface that drew before it to draw again
	if (ring && ring.asset !== announcedRing) announceRing(ring.asset)
	return ring
}

/** Said once per asset, and followed by one redraw, so a surface that drew before the ring was known catches up */
function announceRing(asset: string): void {
	announcedRing = asset
	log(`decoration: ready, ${asset}`)
	setTimeout(() => {
		try {
			// The picture of his id may already be in a memo: it is cleared before the draw, so the draw rebuilds it
			clearDecorationCaches('ring ready')
			bumpVersion()
			redraw()
		} catch {
			// Best effort.
		}
	}, 0)
}

function decorationNow(): Ring | undefined {
	let ring: Ring | undefined
	try {
		ring = ringFrom(profileNow())
	} catch {
		return undefined
	}
	return ring
}

/** Discord names its avatar sizes in words as often as in pixels: these are the ones it asks with */
const SIZE_TOKENS: Record<string, number> = { xxlarge: 80, xlarge: 64, large: 48, medium: 40, small: 32, xsmall: 24 }

/**
 * The decoration size a size argument asks for: a word, a `youBar60` style token, a number, or a record holding one.
 * A word this build does not know still answers a sane 40px, because a size that answers nothing is a ring with no size.
 */
function sizeFromToken(value: Any, depth = 0): number | undefined {
	if (depth > 2 || value === null || value === undefined) return undefined
	if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 1.25) : undefined
	if (typeof value === 'object') {
		for (const key of ['size', 'avatarSize', 'cutout', 'width', 'height', 'value']) {
			const found = sizeFromToken((value as Any)[key], depth + 1)
			if (found) return found
		}
		return undefined
	}
	if (typeof value !== 'string') return undefined
	const word = value.toLowerCase()
	const known = SIZE_TOKENS[word]
	if (known) return known
	// `youBar60`, `chatRow32`: the number at the end is the avatar's own size
	const digits = /(\d+)\s*$/.exec(word)
	if (digits) return Math.round(Number(digits[1]) * 1.25)
	return 40
}

/**
 * Whether the element whose picture this is, is his: his id in the props, or his id inside the picture address itself.
 * Nothing else counts, so another account's avatar can never be handed his ring.
 */
function isHis(uri: string, props: Any, me: string | undefined): boolean {
	if (!me) return false
	const named = props?.userId ?? props?.user ?? props?.author ?? props?.profile?.userId
	if (typeof named === 'string' ? named === me : named?.id === me || named?.userId === me) return true
	return uri.includes(me)
}

/**
 * Whether the element's own decoration record names his decoration. The decoration picture element carries no user id at
 * all - only the record it is drawing - so this is the identity it has: if the record names his asset or his sku, the
 * picture it is about to draw is his. Another account's record names a different asset, and a shop tile carries no
 * record, so neither can qualify.
 */
function recordNamesHis(props: Any, ring: { asset: string; sku: string; }): boolean {
	for (const record of [props?.avatarDecoration, props?.avatarDecorationData]) {
		if (!record || typeof record !== 'object') continue
		const asset = typeof (record as Any).asset === 'string' ? (record as Any).asset : undefined
		const sku = typeof (record as Any).skuId === 'string' ? (record as Any).skuId : undefined
		if (asset && (asset === ring.asset || asset === ring.sku)) return true
		if (sku && (sku === ring.sku || sku === ring.asset)) return true
	}
	return false
}

const pictureSaid = new Set<string>()
let ifNotExpiredSaid = false

/**
 * A sku as Discord writes it: a number, held in a string field or as a number. An asset is never a sku, and a record
 * whose sku field holds an asset is rejected - which is what made Discord fall back to its own decoration.
 */
function skuOf(record: Any): string | undefined {
	try {
		const sku = record?.skuId ?? record?.sku
		if (typeof sku === 'string' && /^\d{5,25}$/.test(sku)) return sku
		// A sku is a snowflake: a number that big has already lost digits, so only a safe integer is taken as one
		if (typeof sku === 'number' && Number.isSafeInteger(sku) && String(sku).length >= 5) return String(sku)
		return undefined
	} catch {
		return undefined
	}
}

/**
 * Whether a sku is usable: a numeric snowflake that is not the asset itself. A record carrying an asset in its sku field
 * is one Discord rejects, and it was put there by an earlier build of ours, so it is repaired rather than preserved.
 */
/** Skus seen in his records that are not collectibles skus at all: never written into a record, whatever says so */
const BLOCKED_SKUS = new Set<string>(['1572019899818315888'])
let blockedSaid = false

function validSku(sku: string | undefined, asset: string): string | undefined {
	if (sku && BLOCKED_SKUS.has(sku)) return undefined
	if (!sku) return undefined
	if (!/^\d{5,25}$/.test(sku)) return undefined
	if (sku === asset) return undefined
	return sku
}

let lastRecordAsset: string | undefined
let profileRecordSaid = false

/**
 * The record to hand an element: his asset, and the sku the element already carries - then the last sku seen on screen,
 * then his own from settings. Never the asset in the sku field; with no sku at all the field is left out.
 */
/**
 * The record to hand: his asset, and a sku only when the client itself gave us one beside that same asset. Nothing else
 * may put a sku in here - a sku that does not belong to the asset is a record Discord resolves to another decoration or
 * refuses outright, which is what broke the ring everywhere. A sku that fails the test is dropped, never substituted.
 */
function recordForHisAsset(asset: string, sku?: string): { record: Any; from: string; } {
	// The decoration he picked in our settings carries its own id in Discord's catalogue, and that id goes on the record
	// beside its asset. It is only ever a real snowflake: an asset string in the sku field is what made the client refuse
	// the decoration everywhere, so anything that is not fifteen to twenty-five digits is dropped rather than guessed at.
	const clean = typeof sku === 'string' && /^\d{15,25}$/.test(sku.trim()) ? sku.trim() : ''
	if (!clean) return { record: { asset, expiresAt: null }, from: 'none' }
	return { record: { skuId: clean, asset, expiresAt: null }, from: 'his own decoration id' }
}

/** A value as one short line, for a log that has to say what an element was handed */
function shortValue(value: Any): string {
	try {
		if (value === null) return 'null'
		if (value === undefined) return 'undefined'
		if (typeof value === 'string') return value.slice(0, 60)
		if (typeof value !== 'object') return String(value).slice(0, 60)
		const keys = Object.keys(value).slice(0, 8)
		return `{${keys.map(key => `${key}=${String((value as Any)[key]).slice(0, 40)}`).join(',')}}`
	} catch {
		return 'unreadable'
	}
}

/** The child walk's own count, for the one line that says whether there was anything inside to rewrite */
let walkStats: { visited: number; images: number; rewritten: number; } | undefined
let walkSaid = false

/** A picture address that is missing, empty, or one of the collectibles shapes: the ones that never load for him */
function needsHisPicture(value: Any): boolean {
	const uri = typeof value === 'string' ? value : typeof value?.uri === 'string' ? value.uri : ''
	if (!uri) return true
	return /collectibles-shop|avatar-decoration/.test(uri)
}

/**
 * Walks an element's children and hands his picture to any image inside it that has none, or has one of the collectibles
 * shapes that no longer load. Only ever called on an element whose own decoration record is his, so nothing outside his
 * own decoration can be touched. Returns undefined when nothing changed.
 */
function rewriteChildren(children: Any, url: string, depth = 0): Any {
	if (depth > 5 || children === null || children === undefined) return undefined
	if (Array.isArray(children)) {
		let changed = false
		const nextChildren = children.map(child => {
			const rewritten = rewriteChildren(child, url, depth + 1)
			if (rewritten !== undefined) changed = true
			return rewritten === undefined ? child : rewritten
		})
		return changed ? nextChildren : undefined
	}
	if (typeof children !== 'object') return undefined
	const props = (children as Any).props
	if (!props || typeof props !== 'object') return undefined
	if (walkStats) walkStats.visited++
	if (props[OUR_ROW_MARK] === true) return undefined
	if ('source' in props) {
		if (walkStats) walkStats.images++
		if (walkStats) walkStats.rewritten += needsHisPicture(props.source) ? 1 : 0
	}
	// An image: no picture, or a collectibles picture that will not load
	if ('source' in props && needsHisPicture(props.source)) {
		if (!pictureSaid.has('rewritten')) {
			pictureSaid.add('rewritten')
			log(`decoration picture: rewritten inside ${String(props.source === undefined ? 'no source' : 'a collectibles source')} at ${Object.keys(props).slice(0, 12).join(',')}`)
		}
		return { ...(children as Any), props: { ...props, source: { uri: url } } }
	}
	if (props.children !== undefined) {
		const inner = rewriteChildren(props.children, url, depth + 1)
		if (inner !== undefined) return { ...(children as Any), props: { ...props, children: inner } }
	}
	return undefined
}

const ringSaid = new Set<string>()

/**
 * A census of the elements that carry a decoration, written to the log rather than guessed at: what each one holds and
 * which of its props names a user. The first few distinct shapes are listed, then a total, so the identity signal on his
 * own avatar element is read from his own log.
 */
let decorationElements = 0
let wrapperSaid = false
let decorationTotalSaid = false
const censusSaid = new Set<string>()

/** The user id a value names, whether it is a snowflake, a picture of one, or a record holding one */
function idShaped(value: Any, depth = 0): string | undefined {
	if (depth > 2 || value === null || value === undefined) return undefined
	if (typeof value === 'string') {
		if (/^\d{15,25}$/.test(value)) return value
		const inUri = /\/avatars\/(\d{15,25})\//.exec(value)
		return inUri ? inUri[1] : undefined
	}
	if (typeof value === 'number') return Number.isFinite(value) && String(value).length >= 15 ? String(value) : undefined
	if (typeof value !== 'object') return undefined
	for (const key of ['id', 'userId', 'user', 'author', 'profile']) {
		const found = idShaped((value as Any)[key], depth + 1)
		if (found) return found
	}
	return undefined
}

function censusDecoration(props: Any): void {
	try {
		decorationElements++
		const keys = Object.keys(props)
		if (censusSaid.size < 5) {
			const signature = keys.slice().sort().join(',')
			if (!censusSaid.has(signature)) {
				censusSaid.add(signature)
				const named = keys
					.map(key => [key, idShaped((props as Any)[key])] as const)
					.filter(entry => !!entry[1])
					.map(entry => `${entry[0]}=${entry[1]}`)
					.join(' ')
				log(`decoration elements: keys ${keys.slice(0, 18).join(',')}; names a user ${named || 'nothing'}`)
			}
		}
		// The newest decoration record on screen: its numeric sku is the one Discord accepts when we hand a record
		for (const record of [(props as Any).avatarDecoration, (props as Any).avatarDecorationData]) {
			const sku = skuOf(record)
			if (sku && BLOCKED_SKUS.has(sku) && !blockedSaid) {
				blockedSaid = true
				log(`decoration: a blocked sku came back on a record (${sku}) and is never used`)
			}
			const asset = typeof (record as Any)?.asset === 'string' ? (record as Any).asset : undefined
			if (asset) lastRecordAsset = asset
		}
		// The wrapper that carries his record and names nobody: what its record actually holds, and whether it has
		// children at all, is the whole question for the child walk
		if (!wrapperSaid && !keys.some(key => idShaped((props as Any)[key]) !== undefined)) {
			wrapperSaid = true
			const record = (props as Any).avatarDecoration ?? (props as Any).avatarDecorationData
			const sku = record && typeof record === 'object' ? ((record as Any).skuId ?? (record as Any).sku) : undefined
			log(`decoration wrapper: avatarDecoration=${shortValue(record)} sku=${shortValue(sku)} children=${props.children === undefined ? 'none' : describeChildren(props.children)}`)
		}
		if (!decorationTotalSaid) {
			decorationTotalSaid = true
			setTimeout(() => {
				try {
					log(`decoration elements: ${decorationElements} carried a decoration prop`)
				} catch {
					// Nothing to add.
				}
			}, 8000)
		}
	} catch {
		// A census that cannot be written says nothing about the element.
	}
}

/** Entry points that answer a list, a table or a function rather than one decoration: never substituted */
const LIST_SHAPED = /section|purchase|categor|list|table|count|all/i

/** One entry point that can answer a decoration, answering ours for him and its own for everyone else */
/**
 * The links that can answer a decoration, and the originals behind them, so a memoised picture can be cleared rather
 * than sat under: a cache keyed by user id holds the picture built before the link was ours.
 */
const decorationLinks: Array<{ label: string; holder: Any; key: string; }> = []
const decorationOriginals: Any[] = []
let decorationCacheSaid = 0

/** A memo's cache, when the function carries one: a Map, or anything with clear() */
function cacheOf(fn: Any): Any {
	try {
		const cache = fn?.cache
		if (!cache) return undefined
		if (typeof cache.clear === 'function') return cache
		if (typeof cache.delete === 'function' && typeof cache.forEach === 'function') return cache
		return undefined
	} catch {
		return undefined
	}
}

/** Clears every memoised decoration picture we can reach, so the next ask is built again - this time by us */
function clearDecorationCaches(why: string): number {
	let cleared = 0
	const seen = new Set<Any>()
	for (const fn of [...decorationOriginals, ...decorationLinks.map(link => link.holder?.[link.key])]) {
		const cache = cacheOf(fn)
		if (!cache || seen.has(cache)) continue
		seen.add(cache)
		try {
			cache.clear()
			cleared++
		} catch {
			// A cache that will not clear is left alone.
		}
	}
	if (cleared && decorationCacheSaid < 4) {
		decorationCacheSaid++
		log(`decoration cache: cleared ${cleared} (${why})`)
	}
	return cleared
}

/**
 * Whether his own decoration is in a call's arguments: as a string, or inside the record a builder is handed. This is the
 * identity a builder has when it is given an asset rather than a user.
 */
function argsNameHisAsset(args: Any[], ring: { asset: string; sku: string; }): boolean {
	const wanted = [ring.asset, ring.sku].filter(text => !!text)
	if (!wanted.length) return false
	const seen = new Set<Any>()
	const walk = (value: Any, depth: number): boolean => {
		if (depth > 2 || value === null || value === undefined) return false
		if (typeof value === 'string') return wanted.some(text => value.includes(text))
		if (typeof value !== 'object') return false
		if (seen.has(value)) return false
		seen.add(value)
		for (const key of ['asset', 'skuId', 'sku', 'avatarDecoration', 'avatarDecorationData', 'decoration', 'url', 'uri']) {
			if (walk((value as Any)[key], depth + 1)) return true
		}
		return false
	}
	try {
		return args.some(value => walk(value, 0))
	} catch {
		return false
	}
}

function decorationEntry(name: string, original: Any): Any {
	return function (this: Any, ...args: Any[]) {
		const ring = decorationNow()
		// A list, a section list or a purchase table is not one decoration: those answers are handed back exactly as
		// they came, because a caller that maps or calls them breaks the moment the shape changes
		if (LIST_SHAPED.test(name)) return original.apply(this, args)
		const first = args[0]
		// A size is asked with a word as often as with a number, and a word is not a user: those calls are answered
		// with a size whether or not the argument names him, because that is what a ring with no size was missing
		if (ring && /decoration(size|cutout)/i.test(name)) {
			const measured = original.apply(this, args)
			if (measured !== undefined && measured !== null) return measured
			return sizeFromToken(first) ?? sizeFromToken(args[1]) ?? measured
		}
		const id = typeof first === 'string' ? first : first?.userId ?? first?.user?.id ?? first?.id
		// The builder is often handed the asset, not the user: his own asset or sku in the arguments is his identity too
		const namesHisAsset = !!ring && argsNameHisAsset(args, ring)
		// A call with no arguments at all is about the signed-in account. A call that carries a record but names nobody is
		// not: that is how the wide match painted his ring on every avatar, so it passes straight through.
		const ours = !!ring && (isMe(id) || namesHisAsset || (id === undefined && args.length === 0))
		// The variant the You bar asks is the only one called with no id at all: it reads a current-user source of its own,
		// so what the store holds at that exact moment is the thing worth saying
		if (/IfNotExpired/i.test(name) && !ifNotExpiredSaid) {
			ifNotExpiredSaid = true
			let stored = 'none'
			try {
				const current = (Stores as Any)?.UserStore?.getCurrentUser?.() as Any
				const record = current?.avatarDecoration ?? current?.avatarDecorationData
				stored = record ? `${String(record.asset ?? 'no asset')}/${String(record.skuId ?? 'no sku')}` : 'none'
			} catch {
				stored = 'unreadable'
			}
			log(`decoration IfNotExpired: asked with ${args.length} arguments (id ${String(id ?? 'none')}), we answer ${ring ? ring.asset : 'nothing'}; the store holds ${stored}`)
		}
		const askedKey = `${name}|${String(id ?? 'no id')}`
		if (!askedSaid.has(askedKey) && askedSaid.size < 24) {
			askedSaid.add(askedKey)
			log(`decoration asked: ${name} for ${String(id ?? 'no id').slice(0, 20)} ready=${ours ? 'yes' : 'no'}`)
		}
		if (!ours) return original.apply(this, args)
		const said = () => {
			if (drawnSaid.has(name)) return
			drawnSaid.add(name)
			log(`decoration drawn: ${name} ${ring!.asset}`)
		}
		// The name says which shape this entry point answers with; where it does not, the shape of its own answer does
		if (/url$/i.test(name)) {
			said()
			return ring!.url
		}
		if (/source$/i.test(name) || /image$/i.test(name)) {
			said()
			return ring!.source
		}
		if (/data$/i.test(name)) {
			said()
			// No skuId: this answer used to put the asset in the sku field, and that is the record every surface then
			// read back as if the client had given it to us
			return { asset: ring!.asset, expiresAt: null }
		}
		const answer = original.apply(this, args)
		said()
		if (Array.isArray(answer) || typeof answer === 'function') return answer
		if (typeof answer === 'string') return ring!.url
		if (answer && typeof answer === 'object') {
			if ('uri' in answer) return ring!.source
			const copy = { ...answer, asset: ring!.asset }
			try {
				delete (copy as Any).skuId
				delete (copy as Any).sku
			} catch {
				// A record that will not take the change goes out as it is.
			}
			return copy
		}
		return ring!.url
	}
}

/**
 * The exports that answer his picture and his ring, by the name the client knows them by. A props filter can initialize a
 * module to check its exports, which a raw scan cannot: that is the whole difference between finding these at start and
 * finding them only after some screen has required them.
 */
const NAMED_AVATAR_EXPORTS = ['getUserAvatarURL', 'getUserAvatarSource']
const NAMED_DECORATION_EXPORTS = [
	'getAvatarDecorationURL',
	'getAvatarDecorationSource',
	'getDecorationSizeForAvatarSize',
	'getDecorationCutoutForAvatarCutout',
	'useAvatarDecoration',
	'getAvatarDecoration',
	'useAvatarDecorationIfNotExpired',
	'useUserAvatarDecoration',
]
/** The store-shaped ones are left to the retry: a purchases or settings store must not be forced to load early */
const NAMED_STORE_EXPORTS = ['useAvatarDecorationSettings', 'getAvatarDecorations', 'getAvatarDecorationsFromPurchases', 'getAvatarDecorationsFromCategories']
const namedAttached = new Set<string>()
let namedSubscribed = false
let namedSaid = ''

/** Wraps one named export on the module that carries it, once */
function wrapNamedExport(name: string, module: Any, undos: Array<(() => void) | null>): boolean {
	if (!module || typeof module !== 'object' || typeof (module as Any)[name] !== 'function') return false
	if (namedAttached.has(name)) return true
	namedAttached.add(name)
	const avatar = NAMED_AVATAR_EXPORTS.includes(name)
	const undo = wrap(
		module as Any,
		name,
		original =>
			avatar
				? name === 'getUserAvatarSource'
					? function (this: Any, user: Any, ...rest: unknown[]) {
						const profile = profileNow()
						if (profile?.avatar && isMe(user?.id ?? user?.userId)) return { uri: profile.avatar }
						return original.call(this, user, ...rest)
					}
					: function (this: Any, user: Any, ...rest: unknown[]) {
						const profile = profileNow()
						if (profile?.avatar && isMe(user?.id ?? user?.userId)) return profile.avatar
						return original.call(this, user, ...rest)
					}
				: decorationEntry(name, original),
		`named ${name}`,
	)
	undos.push(undo)
	return true
}

/**
 * Asks for each of those by name - which initializes its module - and subscribes to each one, so a module the client has
 * not needed yet is wrapped the instant it exists and the screen that needs it draws the ring without a channel opening.
 */
function attachNamedExports(undos: Array<(() => void) | null>): number {
	const names = [...NAMED_AVATAR_EXPORTS, ...NAMED_DECORATION_EXPORTS]
	let count = 0
	for (const name of names) {
		if (namedAttached.has(name)) {
			count++
			continue
		}
		try {
			const found = lookupModule(withProps(name)) as unknown as [Any]
			if (wrapNamedExport(name, found?.[0], undos)) count++
		} catch (error) {
			noteError(`named export ${name}`, error)
		}
	}
	if (!namedSubscribed) {
		namedSubscribed = true
		for (const name of names) {
			try {
				const off = getModules(withProps(name), (module: Any) => {
					try {
						if (!wrapNamedExport(name, module, undos)) return
						bumpVersion()
						redraw()
						log(`named export: ${name} arrived, drawn again`)
					} catch (error) {
						noteError(`named export ${name} late`, error)
					}
				})
				undos.push(typeof off === 'function' ? off : null)
			} catch (error) {
				noteError(`named export subscribe ${name}`, error)
			}
		}
	}
	if (NAMED_AVATAR_EXPORTS.some(name => namedAttached.has(name))) attached.add('avatar')
	if (NAMED_DECORATION_EXPORTS.some(name => namedAttached.has(name))) attached.add('decoration')
	const line = `${namedAttached.size} of ${names.length}`
	if (line !== namedSaid) {
		namedSaid = line
		const out = names.filter(name => !namedAttached.has(name))
		log(`named exports: ${line} wrapped${out.length ? `, still out: ${out.join(',')}` : ''} (left to the retry: ${NAMED_STORE_EXPORTS.join(',')})`)
	}
	return count
}

/** Wraps every entry point the registry carries that can answer a decoration, not only the one name we knew */
function attachDecorationPatches(undos: Array<(() => void) | null>): number {
	let count = 0
	// Getters and builders alike: the address is built somewhere, and a cached picture sits above the builder
	const isEntry = (value: string): boolean => /decoration/i.test(value) && /^(get|use|resolve|compute|find|build|make|construct|create|format|render)/i.test(value)
	// A minified name says nothing: a function whose own source talks about a decoration address is a builder as well
	const sourceIsBuilder = (fn: Any): boolean => {
		try {
			const source = String(fn).slice(0, 4000)
			if (!/decoration/i.test(source)) return false
			return /avatar-decoration|collectibles-shop|cdn\.discordapp|media\/v1/i.test(source) || /(url|asset|source)/i.test(source)
		} catch {
			return false
		}
	}
	try {
		walkAll((exports: Any) => {
			try {
				if (!exports || (typeof exports !== 'object' && typeof exports !== 'function')) return true
				const fallback = exports?.default
				const keys = new Set<string>(Object.keys(exports))
				if (fallback && (typeof fallback === 'object' || typeof fallback === 'function')) {
					for (const key of Object.keys(fallback)) keys.add(key)
				}
				for (const key of keys) {
					const holder = typeof exports[key] === 'function' ? exports : typeof fallback?.[key] === 'function' ? fallback : undefined
					if (!holder) continue
					const fn = holder[key]
					if (typeof fn !== 'function') continue
					const name = String(fn.name || key)
					const named = isEntry(name) || isEntry(key)
					if (!named && !sourceIsBuilder(fn)) continue
					const label = isEntry(name) ? name : isEntry(key) ? key : (name || key)
					if (decorationWrapped.has(label)) continue
					decorationWrapped.add(label)
					const undo = wrap(holder, key, original => {
						try {
							decorationOriginals.push(original)
						} catch {
							// The original is only needed for its cache.
						}
						return decorationEntry(label, original)
					})
					undos.push(undo)
					if (undo) {
						count++
						try {
							decorationLinks.push({ label, holder, key })
						} catch {
							// The cache is the only thing lost.
						}
						log(`decoration link: ${label} wrapped (arity ${fn.length}, cache ${cacheOf(fn) ? 'yes' : 'no'}, by ${named ? 'name' : 'source'})`)
					}
				}
			} catch {
				// One module that cannot be read says nothing about the rest.
			}
			return true
		})
	} catch (error) {
		noteError('decoration entry points', error)
	}
	return count
}

const decorationWrapped = new Set<string>()
let decorationRedrawSaid = false

function findHolders(wanted: string[]): Record<string, { holder: Any; key: string; }> {
	const found: Record<string, { holder: Any; key: string; }> = {}
	const left = new Set(wanted)
	if (!left.size) return found
	try {
		walkAll((exports: Any) => {
				if (!left.size) return false
				try {
					if (!exports || (typeof exports !== 'object' && typeof exports !== 'function')) return
					const fallback = exports?.default
					for (const name of [...left]) {
						if (typeof exports === 'function' && exports.name === name) {
							found[name] = { holder: { default: exports }, key: 'default' }
						} else if (typeof exports[name] === 'function') {
							found[name] = { holder: exports, key: name }
						} else if (typeof fallback?.[name] === 'function') {
							found[name] = { holder: fallback, key: name }
						} else if (typeof fallback === 'function' && fallback.name === name) {
							found[name] = { holder: exports, key: 'default' }
						} else {
							continue
						}
						left.delete(name)
					}
				} catch {
					// One module that cannot be read says nothing about the rest.
				}
				return left.size > 0
		})
	} catch (error) {
		noteError('find modules', error)
	}
	return found
}

/** Collected during the walk's own pass, so it reports exactly the modules the walk looked at */
const surfaces: Record<string, string[]> = { jsx: [], avatar: [], banner: [], badge: [], decoration: [], name: [], userFunction: [] }
let surfacesModules = 0
let surfacesSaid = false
let surfacesWalked = false
let rowSaid = false
let overflowSaid = false
let catalogSaid = false
let rowPropsSaid = false
let scrollerFoundSaid = false
let scrollerMissSaid = false
let rowShapeSaid = false
let rowPropSaid = false
let rowSliceSaid = false
let rowTypeSaid = false
/** The marker carried by every element this file builds for the row, so the hook never treats one as a client row */
const OUR_ROW_MARK = '__mbRows'
const ourRowProps: Any = typeof WeakSet === 'function' ? new WeakSet() : undefined
/** The replacement built for a badge row, keyed by something that survives a re-render (see rowKey) */
const rowPlans: Any = typeof Map === 'function' ? new Map<string, Any>() : undefined
let rowKeySaid = false
/** One element type may be wrapped this many times in a second; past that the wrapping stops, so a loop cannot freeze */
const MAX_WRAPS_PER_SECOND = 50
let wrapWindow: { at: number; counts: Map<string, number> } = { at: 0, counts: new Map() }
let wrapStopSaid = false
/**
 * One line per badge row actually drawn. A probe of our own sits between the column and the row, so a row drawn more
 * than once says so every time: the same container and the same ids means the same row rendered again, different ids
 * means a different row. The probe is one stable type, so nothing remounts between draws.
 */
let rowDrawLines = 0
const ROW_DRAW_LINES = 30
let rowContainerSerial = 0
let resliceSaid = false
let rowChildrenSaid = false
let rowHandedSaid = false
/** The replacement already worked out for one row element, so the same element coming back gets the same answer */
/**
 * A badge row's key that survives a re-render. The client builds a fresh element object on every render, so the props
 * object can never say "this row was already sliced": the user, the badge list and the width can. The list is hashed so
 * the key stays short.
 */
function rowKey(props: Any, list: Any[]): string {
	const who = String(props.userId ?? props.user?.id ?? props.user ?? props.profile?.userId ?? 'me').slice(0, 24)
	const ids = list.map(entry => badgeIdText(entry)).join('.')
	let hash = 2166136261
	for (let at = 0; at < ids.length; at++) {
		hash ^= ids.charCodeAt(at)
		hash = Math.imul(hash, 16777619)
	}
	return `${who}:${list.length}:${Math.round(windowWidth().width)}:${(hash >>> 0).toString(36)}`
}
function BadgeRowProbe(props: Any): Any {
	try {
		if (rowDrawLines < ROW_DRAW_LINES) {
			rowDrawLines++
			log(`badge row drawn: container ${String(props.__container)} row ${String(props.__row)} of ${String(props.__count)} [${String(props.__ids)}] under ${String(props.__under)}`)
			if (rowDrawLines === ROW_DRAW_LINES) log('badge row: further draws not logged')
		}
	} catch {
		// A diagnostic never stops a draw.
	}
	return props.__rowNode
}
/** A badge's own id, short, for the draw line */
function badgeIdText(entry: Any): string {
	try {
		const id = String(entry?.id ?? entry?.badge_id ?? entry?.props?.id ?? '')
		return id.split(PROFILE_BADGE_PREFIX).join('') || 'none'
	} catch {
		return 'none'
	}
}
/** The list the row is answered with, and the data it was worked out from */
let rowCache: { version: number; list: Any[] | undefined } | undefined
let sawAttach = false

function collectSurfaces(exports: Any): void {
	try {
		if (!exports || (typeof exports !== 'object' && typeof exports !== 'function')) return
		surfacesModules++
		const keys = Object.keys(exports)
		const inner = exports?.default && typeof exports.default === 'object' ? Object.keys(exports.default) : []
		const list = [...keys, ...inner].join(',')
		const lower = list.toLowerCase()
		if (keys.includes('jsx') || keys.includes('jsxs')) surfaces.jsx.push(list)
		if (lower.includes('avatar')) surfaces.avatar.push(list)
		if (lower.includes('banner')) surfaces.banner.push(list)
		if (lower.includes('badge')) surfaces.badge.push(list)
		if (lower.includes('decoration')) surfaces.decoration.push(list)
		if (lower.includes('name')) surfaces.name.push(list)
		for (const key of keys) {
			const value = (exports as Any)[key]
			if (typeof value !== 'function' || value.length < 1) continue
			let source = ''
			try {
				source = Function.prototype.toString.call(value)
			} catch {
				continue
			}
			if (source && /badge|avatar|banner|decoration/i.test(source)) surfaces.userFunction.push(`${list} -> ${key}`)
		}
	} catch {
		// One module that cannot be read says nothing about the rest.
	}
}

/** One block, once: what the walk itself saw, with the number of modules it looked at */
function saySurfaces(): void {
	if (surfacesSaid) return
	surfacesSaid = true
	log(`— surfaces — looked at ${surfacesModules} modules; this pass attached: ${[...attached].join(', ') || 'nothing'}`)
}

/**
 * Discord's badge hook, found by what it does rather than by its name: his build has no module called useBadges, but a
 * function whose source talks about badges and returns a list of them is the one the profile row asks.
 */
function findBadgeHook(): { holder: Any; key: string; } | null {
	let found: { holder: Any; key: string; } | null = null
	try {
		walkAll((exports: Any) => {
				if (found) return false
				if (!exports || typeof exports !== 'object') return
				try {
					for (const [key, value] of Object.entries(exports)) {
						if (typeof value !== 'function' || value.length < 1) continue
						let source = ''
						try {
							source = Function.prototype.toString.call(value)
						} catch {
							continue
						}
						if (!source || source.length < 40 || source === '[bytecode]') continue
						// A minified build keeps its strings and property names but not its variable names: any mention
						// of a badge is worth trying, and the wrapper below only answers a list that is badges
						if (!/badge/i.test(source)) continue
						found = { holder: exports, key }
						return
					}
				} catch {
					// One module that cannot be read says nothing about the rest.
				}
				return !found
		})
	} catch (error) {
		noteError('find badge hook', error)
	}
	return found
}

/**
 * Discord's own badge directory, read once per version. It is the only place a badge's real id and its picture live:
 * an id Discord does not know draws as an empty slot however good the picture is, which is what made every badge
 * transparent until now.
 */
let directoryCache: { version: number; entries: Any[]; } | null = null
let directoryShapeSaid = false

/** A badge as the directory carries it: an id and something to draw it with, and no store plumbing */
function badgeShaped(value: Any): boolean {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false
	const id = value.badge_id ?? value.id
	const named = typeof id === 'string' && !!id && id.length <= 64
	// A few of Discord's own directory entries carry a number for an id
	if (!named && !(typeof id === 'number' && Number.isFinite(id))) return false
	return 'icon' in value || 'description' in value || 'name' in value || 'image' in value
}

/** A list of badges, from an array, a Map or an object keyed by id */
function badgeListIn(value: Any): Any[] | undefined {
	try {
		let list: Any[]
		if (value instanceof Map) list = [...value.values()]
		else if (Array.isArray(value)) list = value
		else if (value && typeof value === 'object') list = Object.values(value)
		else return undefined
		const shaped = list.filter(badgeShaped)
		// A list is only taken as the directory when it is mostly badges: a module of mixed exports is not one
		if (shaped.length < 3 || shaped.length < list.length * 0.8) return undefined
		return shaped
	} catch {
		return undefined
	}
}

/**
 * The badges a store holds, read from its own fields and from the getters on its prototype. A MobX store answers
 * Object.keys with its plumbing only (_changeCallbacks and the like), which is why reading it that way found nothing.
 */
function badgesInStore(store: Any): Any[] | undefined {
	if (!store) return undefined
	for (const name of ['getBadges', 'getDirectory', 'getAll', 'getCatalog']) {
		try {
			const method = store[name]
			if (typeof method !== 'function') continue
			const answer = badgeListIn(method.call(store, myId()))
			if (answer) return answer
		} catch {
			// The next name.
		}
	}
	const keys = new Set<string>(['badges', 'directory', 'catalog', 'catalogue', 'all', 'items', 'list', 'map', 'entries', 'byId', 'by_id'])
	try {
		let proto = Object.getPrototypeOf(store)
		while (proto && proto !== Object.prototype) {
			for (const key of Object.getOwnPropertyNames(proto)) keys.add(key)
			proto = Object.getPrototypeOf(proto)
		}
	} catch {
		// Own keys only.
	}
	try {
		for (const key of Object.getOwnPropertyNames(store)) keys.add(key)
	} catch {
		// Whatever the first pass found.
	}
	for (const key of keys) {
		try {
			const answer = badgeListIn(store[key])
			if (answer) return answer
		} catch {
			// A getter that throws is not the directory.
		}
	}
	return undefined
}

/** The last resort: any module holding a badge-shaped list, read with the synchronous finder, once */
function badgesInModules(): Any[] | undefined {
	try {
		for (const [exports] of lookupModules(() => true) as unknown as Array<[Any, number]>) {
			for (const holder of [exports, exports?.default]) {
				const answer = badgeListIn(holder)
				if (answer && answer.length >= 10) return answer
			}
		}
	} catch (error) {
		noteError('badge directory scan', error)
	}
	return undefined
}

function directoryEntries(): Any[] {
	const cached = directoryCache
	if (cached && cached.version === dataVersion()) return cached.entries
	let entries: Any[] = []
	const tried: string[] = []
	try {
		let store: Any
		try {
			store = findStore('BadgeDirectoryStore', ['getBadges'])
		} catch {
			store = undefined
		}
		if (!store) {
			try {
				const direct = (Stores as Any)?.BadgeDirectoryStore
				if (direct && typeof direct === 'object') store = direct
			} catch {
				// Nothing to fall back to.
			}
		}
		tried.push(store ? 'store' : 'no store')
		const fromStore = badgesInStore(store)
		if (fromStore) entries = fromStore
		// The store the name finds can be a base object with no data on it: the directory is then looked for by shape
		if (!entries.length) {
			tried.push('module scan')
			const fromModules = badgesInModules()
			if (fromModules) entries = fromModules
		}
		if (!entries.length && !directoryShapeSaid) {
			directoryShapeSaid = true
			let shape = 'no store'
			try {
				shape = store ? `store keys ${Object.keys(store).slice(0, 8).join(',') || 'none'}` : 'no store'
			} catch {
				shape = 'store unreadable'
			}
			log(`badge directory: nothing to read (${tried.join(', ')}; ${shape})`)
		} else if (entries.length && !directoryShapeSaid) {
			directoryShapeSaid = true
			log(`badge directory: ${entries.length} entries from ${tried.filter(step => step !== 'no store').join(' then ')}`)
		}
	} catch (error) {
		noteError('badge directory', error)
	}
	// An empty answer is not kept: the directory fills as the app starts, and the next read may have it
	if (entries.length) {
		directoryCache = { version: dataVersion(), entries }
		return entries
	}
	// A read that comes back empty after a good one keeps the good one: that is what emptied the badge pictures and
	// the picker on the second open of the screen
	if (cached?.entries?.length) return cached.entries
	return entries
}

const normal = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** One entry of the directory by any of the names Discord may give it, or one of its tiers */
function directoryBadge(names: string[], tierName?: string): Any | undefined {
	const entries = directoryEntries()
	const wanted = names.map(normal).filter(Boolean)
	const tier = tierName ? normal(tierName) : undefined
	const named = (entry: Any) => [entry?.name, entry?.description, entry?.label].map(normal)
	for (const entry of entries) {
		const entryNames = named(entry)
		const matched = wanted.some(name => entryNames.some(entryName => entryName === name || (!!entryName && entryName.includes(name))))
		if (!tier) {
			if (matched) return entry
			continue
		}
		const tiers: Any[] = Array.isArray(entry?.tiers) ? entry.tiers : []
		for (const one of tiers) {
			const tierNames = [one?.name, one?.label, one?.description].map(normal)
			if (!tierNames.includes(tier)) continue
			// A tier belongs to its entry, so the entry has to match too when there is one to match
			if (!matched && wanted.length && !entryNames.some(entryName => wanted.some(name => !!entryName && entryName.includes(name)))) continue
			return { ...one, badge_id: entry?.badge_id ?? entry?.id ?? one?.badge_id ?? one?.id, name: one?.name ?? tierName, description: one?.description ?? entry?.description }
		}
	}
	return undefined
}

const firstWord = (value: string) => value.split(/[\s(]/)[0]

/** The pictures a directory entry's tiers carry, by tier name, for the editor's pills */
export function directoryTierIcons(entryName: string): Record<string, string> {
	// The art this plugin carries answers first, so the pills are never bare; the directory corrects it when it arrives
	const icons: Record<string, string> = { ...VOID_TIER_ART }
	try {
		const entry = directoryBadge([entryName])
		const tiers: Any[] = Array.isArray(entry?.tiers) ? entry.tiers : []
		const entryPicture = entry?.simple_icon_url ?? entry?.simple_icon_raster_url
		for (const tier of tiers) {
			const name = normal(tier?.name ?? tier?.label ?? tier?.description)
			const picture = tier?.simple_icon_url ?? tier?.simple_icon_raster_url ?? entryPicture
			if (name && typeof picture === 'string' && picture.startsWith('https://')) icons[name] = picture
		}
	} catch {
		// No pictures means the pills are drawn without them.
	}
	return icons
}

/**
 * One badge, as Discord draws it: the directory's own id and picture when the badge is in it, and nothing at all when
 * the directory is readable and has no such badge. An id Discord does not know draws an empty slot, so a badge we
 * cannot place is left out rather than sent to be drawn blank.
 */
/** The font a stored id names, and the effect a stored id names, for drawing a name ourselves */


/**
 * Whether the client carries a renderer for a display name style. Discord ships these as shop items, so a renderer
 * that takes a style and draws the gradient or the outline may exist; this says once whether one was found, so the
 * next log answers it instead of another guess.
 */
let nameRendererSaid = false
function sayNameRenderer(): void {
	if (nameRendererSaid) return
	nameRendererSaid = true
	const found: string[] = []
	try {
		for (const [exports] of lookupModules(() => true) as unknown as Array<[Any, number]>) {
			for (const holder of [exports, exports?.default]) {
				if (!holder || typeof holder !== 'object') continue
				for (const key of Object.keys(holder)) {
					if (!/displayname|namestyle|usernamestyle|styledname/i.test(key)) continue
					found.push(key)
					if (found.length >= 4) break
				}
				if (found.length >= 4) break
			}
			if (found.length >= 4) break
		}
	} catch (error) {
		noteError('name style renderer', error)
	}
	log(found.length ? `name style renderer: found ${found.join(', ')}` : 'name style renderer: none found, the effects are drawn by us')
}

/**
 * What one child of an element is, short: its type name, a few of its prop names, and any badge id it carries.
 * This is a measurement, not a change: it is what tells us whether the badges live in children, in a prop, or
 * somewhere else.
 */
function childShape(value: Any): string {
	try {
		if (value === null || value === undefined) return 'empty'
		if (typeof value === 'string') return `text(${value.slice(0, 12)})`
		if (typeof value === 'number') return `number(${value})`
		if (Array.isArray(value)) return `list(${value.length})`
		if (typeof value !== 'object') return typeof value
		const type = typeof value.type === 'string' ? value.type : (value.type?.displayName || value.type?.name || 'anon')
		const props = value.props && typeof value.props === 'object' ? Object.keys(value.props) : []
		const idKey = props.find(key => /^(id|badge_id|badgeId|badgeID)$/.test(key))
		const idValue = idKey ? String((value.props as Any)[idKey]).slice(0, 24) : ''
		return `${type}(${props.slice(0, 6).join('|')}${idKey ? ` id=${idValue}` : ''})`
	} catch {
		return 'unreadable'
	}
}

/** A short account of what a row element holds, for the one line the log gets */
function describeChildren(children: Any): string {
	const list = Array.isArray(children) ? children : [children]
	const shown = list.slice(0, 6).map(childShape)
	return `${list.length} ${Array.isArray(children) ? 'in a list' : 'single'}: ${shown.join(' ; ')}`
}

/** One badge's width, the gap beside it, and the margin the screen keeps on both sides */
const BADGE_SIZE = 26
const BADGE_GAP = 6
const SIDE_MARGIN = 32
const MAX_BADGE_ROWS = 3

/** The component behind a type that may be a memo or a forwardRef, or undefined when it cannot be unwrapped */
function innerComponent(type: Any): Any {
	if (typeof type === 'function') return type
	try {
		if (type && typeof type === 'object') {
			if (typeof type.type === 'function') return type.type
			if (typeof type.render === 'function') return type.render
		}
	} catch {
		// Nothing to unwrap.
	}
	return undefined
}


/**
 * What the badge row's element type actually is, in one line. The type in the tree is not a plain function, so this
 * says which kind of wrapper it is: an object is named by the tag of its $$typeof symbol and its own keys, a function
 * by its name and whether it is a class.
 */
function typeShape(type: Any): string {
	const tag = (value: Any): string => {
		try {
			if (!value || typeof value !== 'object') return typeof value
			const symbol = (value as Any).$$typeof
			if (!symbol) return 'no tag'
			return String(symbol).replace(/^Symbol\(/, '').replace(/\)$/, '')
		} catch {
			return 'unreadable'
		}
	}
	try {
		if (typeof type === 'function') {
			const renders = !!((type as Any).prototype && typeof (type as Any).prototype.render === 'function')
			return `function ${String((type as Any).name || 'anonymous')}, prototype.render ${renders ? 'yes' : 'no'}`
		}
		if (type && typeof type === 'object') {
			const keys = Object.keys(type).slice(0, 8).join(',')
			const inner = (type as Any).type
			const innerSaid = inner === undefined
				? 'no inner type'
				: `inner ${typeof inner}${typeof inner === 'object' ? ' tagged ' + tag(inner) : ''}`
			return `object, tag ${tag(type)}, keys ${keys}, ${innerSaid}`
		}
		return typeof type
	} catch {
		return 'unreadable'
	}
}

/** A phone screen is never wider than this in dp; a larger number came through in pixels */
const MAX_SCREEN_DP = 600
/** More badges than this on one line is not a line on any phone, whatever width the client reports */
const MAX_PER_ROW = 12

/** The window width in dp, with the number the client actually reported kept beside it for the log */
function windowWidth(): { width: number; raw: number } {
	let raw = 0
	try {
		const measured = Dimensions.get('window')?.width
		if (typeof measured === 'number' && measured > 0) raw = measured
	} catch {
		// The default is used.
	}
	if (!(raw > 0)) return { width: 360, raw: 0 }
	// A phone reports about 390 in dp and about 1080 in pixels, and a pixel number would put every badge on one line
	if (raw > MAX_SCREEN_DP) {
		try {
			const ratio = (PixelRatio as Any)?.get?.()
			if (typeof ratio === 'number' && ratio > 1) {
				const dp = raw / ratio
				if (dp >= 200 && dp <= MAX_SCREEN_DP) return { width: dp, raw }
			}
		} catch {
			// The number is used as it came.
		}
	}
	return { width: raw, raw }
}


/**
 * Whether one more wrap of this element type is allowed this second. A wrap that keeps producing elements of the type
 * it wrapped would never settle, and a screen that never settles is a frozen app, so the count is capped and the stop
 * is said once.
 */
function withinWrapBudget(name: string): boolean {
	const now = Date.now()
	if (now - wrapWindow.at > 1000) wrapWindow = { at: now, counts: new Map() }
	const wraps = (wrapWindow.counts.get(name) ?? 0) + 1
	wrapWindow.counts.set(name, wraps)
	if (wraps > MAX_WRAPS_PER_SECOND) {
		if (!wrapStopSaid) {
			wrapStopSaid = true
			log(`badge rows: stopped, ${name} was wrapped ${wraps} times in a second`)
		}
		return false
	}
	return true
}

/** How many badges go on each row: the width left after the margins, one badge and its gap at a time */
export function rowsFor(width: number, count: number): number[] {
	const usable = Math.max(BADGE_SIZE, width - SIDE_MARGIN)
	const perRow = Math.max(1, Math.min(MAX_PER_ROW, Math.floor(usable / (BADGE_SIZE + BADGE_GAP))))
	const rows: number[] = []
	for (let at = 0; at < count; at += perRow) {
		// The last allowed row takes whatever is left, so no badge is ever dropped
		if (rows.length === MAX_BADGE_ROWS - 1) {
			rows.push(count - at)
			break
		}
		rows.push(Math.min(perRow, count - at))
	}
	return rows
}

type RowPlan = { node: Any; rows: number[]; width: number; raw: number } | { reason: string; width: number; raw: number }

/**
 * The badge row, drawn more than once. The element that draws it is right there in the tree, so its own type is used:
 * the same component, handed one slice of the badge list per row. Nothing is swapped and nothing of ours is rendered
 * inside it, so a row that cannot be sliced is left exactly as it was, and says why.
 */
function slicedRows(type: Any, props: Any, badges: Any[], typeName: string): RowPlan {
	const { width, raw } = windowWidth()
	const component = innerComponent(type)
	if (!component) return { reason: 'the type cannot be unwrapped to a component', width, raw }
	const rows = rowsFor(width, badges.length)
	if (rows.length < 2) {
		return { reason: `all ${badges.length} badges fit one row at ${Math.round(width)} wide (${rows[0] ?? 0} per row)`, width, raw }
	}
	const container = ++rowContainerSerial
	log(`badge rows: container ${container} built inside ${typeName || 'unnamed'} (${rows.length} rows of ${badges.length} badges${props.children === undefined ? '' : ', the element carried children'})`)
	let at = 0
	const node = createElement(
		View,
		{ [OUR_ROW_MARK]: true, style: { flexDirection: 'column', rowGap: 4 } },
		...rows.map((size, index) => {
			const slice = badges.slice(at, at + size)
			at += size
			// If the width was overestimated a row wraps inside itself instead of running off the edge
			const childProps = { ...props, badges: slice, key: `cp-badge-row-${index}`, [OUR_ROW_MARK]: true, style: [props.style, { flexWrap: 'wrap', rowGap: 4 }] }
			// A second guard, in case a marker is ever stripped: the props object itself is remembered
			try {
				ourRowProps?.add(childProps)
			} catch {
				// The marker alone has to do.
			}
			return createElement(BadgeRowProbe, {
				key: `cp-badge-row-${index}`,
				__container: container,
				__row: index + 1,
				__count: rows.length,
				__ids: slice.slice(0, 6).map(badgeIdText).join(','),
				__under: typeName || 'unnamed',
				__rowNode: createElement(component, childProps),
			})
		}),
	)
	try {
		ourRowProps?.add(node.props)
	} catch {
		// The marker alone has to do.
	}
	return { node, rows, width, raw }
}

/** Whether a value holds one of our badges, looking through element props and one level of lists */
function holdsOurs(value: Any, depth = 0): boolean {
	if (!value || depth > 4) return false
	if (Array.isArray(value)) return value.some(item => holdsOurs(item, depth + 1))
	if (typeof value !== 'object') return false
	const id = value.id ?? value.badge_id ?? value.props?.id ?? value.props?.badge_id
	if (typeof id === 'string' && id.startsWith(PROFILE_BADGE_PREFIX)) return true
	if (value.props) {
		if (holdsOurs(value.props.children, depth + 1)) return true
		if (holdsOurs(value.props.badges, depth + 1)) return true
		if (holdsOurs(value.props.data, depth + 1)) return true
	}
	return false
}

/**
 * A value that is text, or nothing. Discord's badge names and descriptions are message descriptors on this client,
 * objects of the form {locale, ast}, and an object in a field that is drawn as text is what React refuses to render.
 */
function textOf(value: Any): string | undefined {
	if (typeof value === 'string') return value || undefined
	if (typeof value === 'number' && Number.isFinite(value)) return String(value)
	return undefined
}

function badgeEntry(names: string[], description: string, tierName?: string, fallbackId?: string, fallbackPicture?: string): Any | undefined {
	const found = directoryBadge(names, tierName)
	const id = found ? textOf(found.badge_id) ?? textOf(found.id) ?? '' : ''
	const picture = textOf(found?.simple_icon_url) ?? textOf(found?.simple_icon_raster_url) ?? textOf(found?.icon) ?? fallbackPicture
	// A badge Discord's directory does not carry is kept with our own id and picture rather than dropped: dropping it
	// made the row show fewer badges than he picked, and took its picture out of the editor with it.
	if (!picture || !picture.startsWith('https://')) return undefined
	const raster = textOf(found?.simple_icon_raster_url) ?? picture
	// Discord builds a badge's picture from its icon hash where it has one, and an empty hash draws the placeholder
	// with a plus in it. The hash is taken from the picture link, and left out entirely when there is none.
	const hash = /badge-icons\/([0-9a-f]{16,64})\./i.exec(picture)?.[1]
	// Only a primitive field of the directory's entry is carried over. Its name, description and tiers can be message
	// descriptors or nested objects, and one of those reaching a text field is what took the You tab down twice.
	const carried: Any = {}
	if (found) {
		for (const [key, value] of Object.entries(found)) {
			if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') carried[key] = value
		}
	}
	const entry: Any = {
		...carried,
		id: PROFILE_BADGE_PREFIX + (id || fallbackId || names[0]),
		badge_id: textOf(found?.badge_id) ?? textOf(found?.id) ?? (id || undefined),
		name: textOf(found?.name) ?? description,
		description: textOf(found?.description) ?? description,
		icon: hash ?? textOf(found?.icon) ?? 'custom',
		iconSrc: picture,
		simple_icon_url: picture,
		simple_icon_raster_url: raster,
	}
	if (found && entry.owned === undefined) entry.owned = true
	return entry
}

/**
 * The row's list in the order he set. A badge's place is worked out from its key with the same function the editor
 * moves it by, and one whose id is not in the order keeps the place it was built in, after the ones that are.
 */
function orderedByLayout(list: Any[], saved: { order?: number[]; hidden?: number[] }): Any[] {
	const keyOf = (entry: Any) => String(entry?.id ?? entry?.badge_id ?? '').replace(PROFILE_BADGE_PREFIX, '')
	const hidden = new Set((saved.hidden ?? []).map(value => String(value)))
	const kept = list.filter(entry => !hidden.has(String(badgeTypeId(keyOf(entry)))))
	const rank = new Map((saved.order ?? []).map((value, at) => [String(value), at]))
	return [...kept].sort((a, b) => (rank.get(String(badgeTypeId(keyOf(a)))) ?? 999) - (rank.get(String(badgeTypeId(keyOf(b)))) ?? 999))
}

function badgeList(profile: Profile): Any[] | undefined {
	const badges = profile.badges
	if (!badges) return undefined
	// Answered even when the directory has not been read: a badge it does not carry is kept with our own id and
	// picture, and passing nothing on let Discord's own badges through with a count he never configured.
	const list: Any[] = []
	const add = (entry: Any | undefined) => {
		if (entry) list.push(entry)
	}

	// Picked from the library of pictures taken off real profiles
	for (const badge of badges.chosen ?? []) {
		if (typeof badge?.url !== 'string') continue
		const hash = /badge-icons\/([0-9a-f]{16,64})\./i.exec(badge.url)?.[1] ?? badge.icon
		add({ id: PROFILE_BADGE_PREFIX + badge.id, badge_id: badge.id, name: badge.description ?? badge.id, description: badge.description ?? badge.id, icon: hash ?? 'custom', iconSrc: badge.url, simple_icon_url: badge.url, simple_icon_raster_url: badge.url })
	}

	// The flag badges
	if (typeof badges.flags === 'number' && badges.flags > 0) {
		for (const flag of BADGES) {
			if (!(badges.flags & flag.flag)) continue
			add(badgeEntry([flag.label], flag.label, undefined, `flag_${flag.flag}`, flag.icon))
		}
	}

	if (typeof badges.nitroLevel === 'number' && badges.nitroLevel >= 0) {
		const level = NITRO_LEVELS[badges.nitroLevel]
		const label = level?.label ?? `Nitro ${badges.nitroLevel}`
		add(badgeEntry(['Nitro', label, firstWord(label)], label, firstWord(label), 'premium', level?.icon))
	}
	if (badges.oldName) {
		add(badgeEntry(['Old username', 'Legacy Username', 'Originally known as'], `Originally known as ${badges.oldName}`, undefined, 'legacy_username', SPECIAL_BADGES.oldname?.icon))
	}
	if (typeof badges.giftTier === 'number' && badges.giftTier >= 0) {
		const tierName = GIFT_TIER_NAMES[badges.giftTier] ?? ''
		const giftId = GIFT_IDS[badges.giftTier]
		add(badgeEntry(['Gifting', 'Gift'], `Gift tier ${badges.giftTier}`, tierName, 'gifting', giftId ? SPECIAL_BADGES[giftId]?.icon : undefined))
	}
	if (typeof badges.boostMonths === 'number' && badges.boostMonths >= 0) {
		const label = BOOST_LABELS[badges.boostMonths] ?? ''
		add(badgeEntry(['Server Booster', 'Boosting', 'Boost'], `Boosting for ${badges.boostMonths} months`, label, 'premium_guild_since', BOOST_ICONS[badges.boostMonths]))
	}

	for (const id of badges.customIds ?? []) {
		if (typeof id !== 'string' || !id) continue
		const known = SPECIAL_BADGES[id]
		const name = known?.label ?? id
		add(badgeEntry([name, name.replace(/\s+[—-]\s+.*$/, '')], name, name.replace(/^.*[—-]\s+/, '') || undefined, id, known?.icon ?? settings().badgeArt?.[id]?.url))
	}

	for (const [key, tier] of Object.entries(badges.tiered ?? {})) {
		if (key === 'the_void') {
			// The Orbs line's Void badge: its tiers and their pictures are Discord's own, read from its directory
			const tierName = VOID_TIERS[tier] ?? String(tier)
			add(badgeEntry(['The Void'], `The Void ${tierName}`, tierName, 'the_void', VOID_TIER_ART[String(tierName).toLowerCase()]))
			continue
		}
		const group = TIERED_BADGES.find(badge => badge.key === key)
		const tierLabel = group?.tiers[tier]?.label ?? String(tier)
		add(badgeEntry([group?.label ?? key], `${key} ${tierLabel}`, tierLabel, key, group?.tiers[tier]?.icon))
	}

	if (!list.length) return undefined
	// The order and the hidden ones he set, in our own screen or in Discord's panel, are kept per account: the row
	// follows them. The order is matched on our own badge key, which is what the editor moves, so the list he moves is
	// the list the row draws.
	try {
		const saved = layoutOf(myId())
		if (saved && (saved.order?.length || saved.hidden?.length)) return orderedByLayout(list, saved)
	} catch {
		// The row keeps the order it was built in.
	}
	return list
}

/**
 * A row that draws every badge it is given. With "Show all badges" on this component is handed to the element that
 * draws the row instead of Discord's own, which stops at six and puts the rest behind a count: our list is drawn whole,
 * each badge by the same component Discord draws a badge with, and by our own picture when that component is missing.
 */
let allBadgesRow: Any = null
let badgeComponentRef: Any = null

/**
 * The list the badge row is answered with: worked out once from the saved profile and kept until the saved data
 * changes. Every caller gets this same list, whether it asks before the badge directory arrived or after it, so the
 * count on a row cannot change between screens for the same saved state.
 */
function rowBadges(): Any[] | undefined {
	const version = dataVersion()
	if (rowCache && rowCache.version === version) return rowCache.list
	const profile = profileNow()
	const list = profile ? badgeList(profile) : undefined
	rowCache = { version, list }
	return list
}

/**
 * Marks a record as having a banner. Discord only builds a banner link for something it believes is one, and the link
 * itself comes from the helper patched below, the way the client does it.
 */
const CUSTOM_BANNER = 'custom_profile_banner'

/** Our badge ids are strings Discord does not know, so its own id mapping has to leave them alone. */
const PROFILE_BADGE_PREFIX = 'cp_'


/** The user Discord is asked for: the name and avatar come from the profile. */
function fakeUser(user: Any, profile: Profile): Any {
	if (!user || typeof user !== 'object') return user
	const cached = userCache.get(user)
	if (cached && cached.version === dataVersion()) return cached.fake
	const overrides: Any = {}
	if (profile.username) overrides.username = profile.username.toLowerCase()
	if (profile.globalName) {
		overrides.globalName = profile.globalName
		overrides.displayName = profile.globalName
	}
	if (profile.avatar) overrides.avatar = profile.avatar
	// The sheet opened from a server draws the banner from the profile's own user copy, not from the profile record:
	// without the marker there it has nothing to draw, which is why the self sheet showed a banner and that one did not
	if (profile.banner) {
		overrides.banner = CUSTOM_BANNER
		overrides.premiumType = 2
	}
	// The nameplate is drawn from the user record, not from the profile: the member list, the DM list and the sheet all
	// read it from there, so it goes on the record itself.
	const decoration = ringFrom(profile)
	if (decoration) {
		// Both fields carry the same object. A string here is what threw inside Discord's own avatar component:
		// it checks `'expiresAt' in decoration`, and a string is not an object to check in.
		const asset = decoration.asset
		const made = recordForHisAsset(asset, decoration.sku)
		const worn = made.record
		overrides.avatarDecoration = worn
		overrides.avatarDecorationData = worn
	}
	// A display name style is drawn by Discord from the record: the style he picked in our settings is written here
	const nameStyle = profile.cosmetics
	if (nameStyle && (typeof nameStyle.nameFont === 'number' || typeof nameStyle.nameEffect === 'number')) {
		overrides.displayNameStyles = {
			fontId: nameStyle.nameFont ?? 0,
			effectId: nameStyle.nameEffect ?? 0,
			colors: nameStyle.nameColors?.filter((value: Any) => typeof value === 'number') ?? [],
		}
	}
	const nameplate = profile.cosmetics?.nameplateSku
	if (nameplate) {
		overrides.collectibles = {
			...((user as Any).collectibles ?? {}),
			nameplate: {
				skuId: nameplate,
				asset: profile.cosmetics?.nameplateAsset || 'nameplate',
				label: profile.cosmetics?.nameplateLabel ?? '',
				palette: profile.cosmetics?.nameplatePalette ?? '',
				expiresAt: null,
			},
		}
	}
	const fake = withOverrides(user, overrides)
	// A record the rest of the app cannot identify is worse than none: a mention of it falls back to raw markup.
	// So the id, the handle and the display name are always on the copy, whatever the original carried.
	if (!fake || fake.id === undefined || fake.id === null) return user
	if (typeof fake.username !== 'string') fake.username = String(user.username ?? '')
	if (typeof fake.discriminator !== 'string') fake.discriminator = String(user.discriminator ?? '0')
	userCache.set(user, { version: dataVersion(), fake })
	return fake
}

/** The profile Discord is asked for: bio, pronouns, colours, banner, badges, shop items. */
function fakeProfile(record: Any, profile: Profile): Any {
	if (!record || typeof record !== 'object') return record
	const cached = profileCache.get(record)
	if (cached && cached.version === dataVersion()) return cached.fake

	const overrides: Any = {}
	if (profile.bio !== undefined) overrides.bio = profile.bio
	if (profile.pronouns !== undefined) overrides.pronouns = profile.pronouns
	if (typeof profile.color1 === 'number') overrides.accentColor = profile.color1
	if (typeof profile.color1 === 'number' || typeof profile.color2 === 'number') {
		const colors = [profile.color1, profile.color2].filter(
			(value): value is number => typeof value === 'number',
		)
		overrides.themeColors = colors
		overrides.theme_colors = colors
	}
	if (profile.banner) {
		overrides.banner = CUSTOM_BANNER
		// Discord draws a banner only for an account it reads as premium, which is why a custom one needs this too
		overrides.premiumType = 2
	}
	if (profile.createdAt) overrides.createdAt = `${profile.createdAt}T00:00:00.000Z`

	const badges = rowBadges()
	// The record carries the list as well as the hook answering it: his build draws the row from one of the two, and
	// an empty record was what let the real badges through instead of ours.
	// Only when the hook is not answering the row: both together showed every badge twice and doubled the overflow
	if (badges && !attached.has('badges')) overrides.badges = badges
	if (record.user && typeof record.user === 'object') {
		// The sheet draws the avatar, the name and the decoration from the profile's own user record
		try {
			overrides.user = fakeUser(record.user, profile)
		} catch (error) {
			noteError('draw profile user', error)
		}
	}

	const shop = profile.cosmetics
	if (shop) {
		// A decoration, effect, frame or nameplate is a Nitro cosmetic to Discord: without this it draws none of them
		if (shop.decoration || shop.effect || shop.frame || shop.nameplateSku) overrides.premiumType = 2
		if (shop.decoration || ringFrom(profile)) {
			// Discord looks the decoration up by sku and builds its picture from the asset. Both fields are objects: an
			// avatar component that checks a field of one throws when it is handed a string.
			const ring = ringFrom(profile)
			const asset = ring?.asset ?? textOf(shop.decorationHash) ?? shop.decoration
			// The profile record carries the decoration whenever the asset is known: gating this on the sku left the
			// record with no decoration at all whenever only the asset had been saved, which is his case
			const made = recordForHisAsset(asset, ring?.sku ?? textOf(shop.decoration))
			overrides.avatarDecorationData = made.record
			overrides.avatarDecoration = made.record
			if (!profileRecordSaid) {
				profileRecordSaid = true
				log(`decoration profile record: handed asset=${asset} sku=${String(made.record.skuId ?? 'none')} (sku from ${made.from})`)
			}
		}
		if (shop.effect) overrides.profileEffect = { skuId: shop.effect }
		if (shop.frame) overrides.profileFrame = { skuId: shop.frame }
		if (shop.nameplateSku) {
			overrides.nameplate = {
				skuId: shop.nameplateSku,
				asset: shop.nameplateAsset || 'nameplate',
				label: shop.nameplateLabel || '',
				palette: shop.nameplatePalette || '',
			}
		}
	}

	// The profile carries its own copy of the user, and some screens draw the name from that copy
	if (record.user) {
		try {
			overrides.user = fakeUser(record.user, profile)
		} catch {
			// The record without it is still a profile.
		}
	}

	const fake = withOverrides(record, overrides)
	profileCache.set(record, { version: dataVersion(), fake })
	return fake
}

// Said once per run, so the log shows the patches being used without a line per draw
let answered = false
function noteAnswered(where: string, id: string): void {
	if (answered) return
	answered = true
	log(`draw: ${where} answered for ${id} with the custom profile`)
}

/** Whether the id passed to a lookup is the signed-in account. */
/**
 * Whether an id is the signed-in account's. Discord does not always hand the same id around: the auth store, the
 * current user and the profile sheet's own records can each carry a different one on a build like this, and a screen
 * that passes the other one would get the real account back. Every id the account is known by counts.
 */
function myIds(): string[] {
	const ids = new Set<string>()
	try {
		const mine = myId()
		if (mine) ids.add(mine)
	} catch {
		// No auth store.
	}
	try {
		const current = (Stores as Any)?.UserStore?.getCurrentUser?.() as Any
		const id = current?.__cp_origUser?.id ?? current?.id
		if (typeof id === 'string' && id) ids.add(id)
	} catch {
		// No user store.
	}
	try {
		for (const key of Object.keys(settings().ported?.accounts ?? {})) if (key) ids.add(key)
	} catch {
		// Nothing saved yet.
	}
	return [...ids]
}

function isMe(id: unknown): boolean {
	if (typeof id !== 'string' || !id) return false
	return myIds().includes(id)
}

/** The account's own record as Discord has it, kept so a guarded save can put the real values back */
let realUser: Any | undefined

/**
 * Which screen is asking for the account record. Both the profile screen and the account screen in Settings read the
 * same record, so the two switches can only be told apart by the caller: the stack is read for the frames that name
 * them. When it says nothing, the profile switch decides and the account screen is never faked on a guess.
 */
function askingScreen(): 'account' | 'profile' | 'unknown' {
	try {
		const stack = String(new Error().stack ?? '')
		const account = /account/i.test(stack)
		const profile = /profile|editprofile/i.test(stack)
		if (account && !profile) return 'account'
		if (profile && !account) return 'profile'
		return 'unknown'
	} catch {
		return 'unknown'
	}
}

let saidScreen = ''
function wantCustomHere(): boolean {
	const { lookInEdit } = settings()
	const screen = askingScreen()
	if (saidScreen !== screen) {
		saidScreen = screen
		log(`edit look: the screen asking is ${screen}`)
	}
	// One switch, and it only ever means the Edit Profile screen
	return lookInEdit === true
}

// What Discord's account update has been called across builds
const UPDATE_ACTIONS = ['updateUser', 'updateProfile', 'updateAccount', 'saveUserSettings', 'updateCurrentUser']

/**
 * The one place a save from the profile screen leaves the phone. Wrapped so that a username or display name still
 * equal to ours is swapped back to the real one before the request goes out; anything he typed himself passes
 * untouched. Without this guard the custom look is never shown on that screen at all.
 */
function installEditLookGuard(undos: Array<(() => void) | null>): boolean {
	let holder: Any | undefined
	let name: string | undefined
	for (const candidate of UPDATE_ACTIONS) {
		try {
			const found = lookupModule(withProps(candidate))[0] as Any | undefined
			if (found && typeof found[candidate] === 'function') {
				holder = found
				name = candidate
				break
			}
		} catch {
			// The next name.
		}
	}
	if (!holder || !name) {
		log(`edit look: no account update action found (tried ${UPDATE_ACTIONS.join(', ')})`)
		return false
	}
	undos.push(
		wrap(
			holder,
			name,
			original =>
				function (this: Any, ...args: unknown[]) {
					try {
						const mine = profileNow()
						const real = realUser
						if (mine && real) {
							const customUsername = mine.username ? mine.username.toLowerCase() : undefined
							const customGlobal = mine.globalName
							for (const arg of args) {
								if (!arg || typeof arg !== 'object') continue
								const payload = arg as Any
								if (customUsername && typeof payload.username === 'string' && payload.username.toLowerCase() === customUsername) {
									payload.username = real.username
								}
								for (const key of ['global_name', 'globalName', 'displayName']) {
									if (customGlobal && typeof payload[key] === 'string' && payload[key] === customGlobal) {
										payload[key] = real.globalName ?? null
									}
								}
							}
						}
					} catch {
						// The request goes out as it was.
					}
					return original.apply(this, args)
				},
			'edit look',
		),
	)
	log(`edit look: guard on ${name}`)
	return true
}

/**
 * The patches that need a module found by hand. They are attached here rather than once at install, because the
 * registry is nearly empty a second after the app starts: the modules a prop filter cannot see are not initialized
 * yet, so the walk found nothing and every one of these was skipped for good. This runs again until all have attached.
 */
const attached = new Set<string>()
/** Lines worth saying once and never again, however many passes run */
const said = new Set<string>()
function sayOnce(key: string, line: string): void {
	if (said.has(key)) return
	said.add(key)
	log(line)
}

/**
 * The avatar, in every place that draws one: the helper module that builds the link or the source, and the user
 * records' own methods, which every screen shares through the prototype. A message row with a link or an embed draws
 * its author from the record rather than from the store, so the record has to answer as well.
 */
function attachAvatarPatches(undos: Array<(() => void) | null>, holders: Record<string, { holder: Any; key: string; }>): void {
	if (!attached.has('avatar')) {
		let icons: Any | undefined
		try {
			icons = lookupModule(withProps('getUserAvatarURL'))[0] as Any | undefined
		} catch (error) {
			noteError('find avatar links', error)
		}
		const link = icons ?? holders.getUserAvatarURL?.holder
		const linkKey = icons ? 'getUserAvatarURL' : holders.getUserAvatarURL?.key
		if (link && linkKey && typeof (link as Any)[linkKey] === 'function') {
			attached.add('avatar')
			undos.push(
				wrap(
					link,
					linkKey,
					original =>
						function (this: Any, user: Any, ...rest: unknown[]) {
							const profile = profileNow()
							if (profile?.avatar && isMe(user?.id ?? user?.userId)) return profile.avatar
							return original.call(this, user, ...rest)
						},
					'avatar links',
				),
			)
			// The same helper's other half: some images are asked for as a source rather than as a url
			const sourceHolder = (icons && typeof (icons as Any).getUserAvatarSource === 'function' ? icons : holders.getUserAvatarSource?.holder) as Any
			if (sourceHolder && typeof sourceHolder.getUserAvatarSource === 'function') {
				undos.push(
					wrap(
						sourceHolder,
						'getUserAvatarSource',
						original =>
							function (this: Any, user: Any, ...rest: unknown[]) {
								const profile = profileNow()
								if (profile?.avatar && isMe(user?.id ?? user?.userId)) return { uri: profile.avatar }
								return original.call(this, user, ...rest)
							},
						'avatar sources',
					),
				)
			}
		} else {
			sayOnce('avatar-links-missing', 'avatar links: not found yet, avatars come from the user record')
		}
	}

	// The class a user record is made from exists before the account is read, so its methods are patched from the
	// module itself: waiting for the signed-in record meant the first screen drew Discord's avatar until something
	// else redrew it
	if (!attached.has('avatar class') && !attached.has('avatar proto')) {
		try {
			// The method lives on the prototype, so the class is found by looking at prototypes rather than at exports
			for (const [exports] of lookupModules(() => true) as unknown as Array<[Any, number]>) {
				for (const holder of [exports, exports?.default]) {
					const proto = (holder as Any)?.prototype
					if (!proto || typeof proto.getAvatarURL !== 'function') continue
					attached.add('avatar class')
					undos.push(
						wrap(
							proto,
							'getAvatarURL',
							original =>
								function (this: Any, ...args: unknown[]) {
									const profile = profileNow()
									if (profile?.avatar && isMe((this as Any)?.id)) return profile.avatar
									return original.apply(this, args)
								},
							'avatar class getAvatarURL',
						),
					)
					if (typeof proto.getAvatarSource === 'function') {
						undos.push(
							wrap(
								proto,
								'getAvatarSource',
								original =>
									function (this: Any, ...args: unknown[]) {
										const profile = profileNow()
										if (profile?.avatar && isMe((this as Any)?.id)) return { uri: profile.avatar }
										return original.apply(this, args)
									},
								'avatar class getAvatarSource',
							),
						)
					}
					log('avatar class: getAvatarURL wrapped before the account is read')
					break
				}
				if (attached.has('avatar class')) break
			}
		} catch (error) {
			noteError('avatar class', error)
		}
	}

	// Every user record shares one prototype, and the rows that draw a link or an embed ask the record itself
	if (!attached.has('avatar proto') && !attached.has('avatar class')) {
		try {
			const current = (Stores as Any)?.UserStore?.getCurrentUser?.() as Any
			const proto = current ? Object.getPrototypeOf(current) : null
			if (proto && typeof proto.getAvatarURL === 'function') {
				attached.add('avatar proto')
				undos.push(
					wrap(
						proto,
						'getAvatarURL',
						original =>
							function (this: Any, ...args: unknown[]) {
								const profile = profileNow()
								if (profile?.avatar && isMe((this as Any)?.id)) return profile.avatar
								return original.apply(this, args)
							},
						'user getAvatarURL',
					),
				)
				if (typeof proto.getAvatarSource === 'function') {
					undos.push(
						wrap(
							proto,
							'getAvatarSource',
							original =>
								function (this: Any, ...args: unknown[]) {
									const profile = profileNow()
									if (profile?.avatar && isMe((this as Any)?.id)) return { uri: profile.avatar }
									return original.apply(this, args)
								},
							'user getAvatarSource',
						),
					)
				}
				if (typeof proto.getBannerURL === 'function') {
					undos.push(
						wrap(
							proto,
							'getBannerURL',
							original =>
								function (this: Any, ...args: unknown[]) {
									const profile = profileNow()
									if (profile?.banner && isMe((this as Any)?.id)) return profile.banner
									return original.apply(this, args)
								},
							'user getBannerURL',
						),
					)
				}
			} else {
				sayOnce('avatar-proto-missing', "user getAvatarURL: not found yet, that path keeps Discord's avatar")
			}
		} catch (error) {
			noteError('user avatar methods', error)
		}
	}
}

function attachModulePatches(undos: Array<(() => void) | null>): number {
	// Each pass collects its own surfaces, so the block describes the pass that printed it
	surfacesModules = 0
	for (const key of Object.keys(surfaces)) surfaces[key].length = 0
	const attachedBefore = attached.size
	let holders: Record<string, { holder: Any; key: string; }> = {}
	// One pass over the registry for what a prop filter cannot see: the banner helper, the profile sheet's own class,
	// the names module, and the two pieces the badge row is drawn from.
	holders = findHolders(['getUserBannerURL', 'getUserAvatarURL', 'getUserAvatarSource', 'getAvatarDecorationURL', 'getAvatarDecorationSource', 'setPendingBadgeDisplayOrder', 'DisplayProfile', 'useName', 'getGlobalName', 'getUserTag', 'useBadges', 'ProfileBadge', 'resolveProfileBadgeId', 'jsx'])

	// Banners: the profile record says there is one, and this is the helper that turns it into a link
	let banners: Any | undefined
	let bannerKey = 'getUserBannerURL'
	try {
		banners = lookupModule(withProps('getUserBannerURL'))[0] as Any | undefined
	} catch (error) {
		noteError('find banner links', error)
	}
	if (!banners && holders.getUserBannerURL) {
		banners = holders.getUserBannerURL.holder
		bannerKey = holders.getUserBannerURL.key
	}
	if (!attached.has('banner') && banners && typeof banners[bannerKey] === 'function') {
			attached.add('banner')
		undos.push(
			wrap(
				banners,
				bannerKey,
				original =>
					function (this: Any, user: Any, ...rest: unknown[]) {
						const profile = profileNow()
						if (profile?.banner && isMe(user?.id ?? user?.userId)) return profile.banner
						return original.call(this, user, ...rest)
					},
				'banner links',
			),
		)
	} else if (!attached.has('banner')) {
		sayOnce('banner-missing', 'banner links: not found, the banner stays Discord\'s')
	}

	// The profile sheet draws the banner with a method of its own, keyed by the user it belongs to
	try {
		let target: Any
		const sheet = holders.DisplayProfile
		if (sheet) target = sheet.holder?.[sheet.key]
		if (!target) target = (lookupModule(withName('DisplayProfile'))[0] as Any)?.default
		const proto = target?.prototype
		if (!attached.has('sheet banner') && proto && typeof proto.getBannerURL === 'function') {
				attached.add('sheet banner')
			undos.push(
				wrap(
					proto,
					'getBannerURL',
					original =>
						function (this: Any, ...args: unknown[]) {
							const profile = profileNow()
							if (profile?.banner && isMe((this as Any)?.userId ?? (this as Any)?.user?.id)) return profile.banner
							return original.apply(this, args)
						},
					'profile sheet banner',
				),
			)
		} else if (!attached.has('sheet banner')) {
			sayOnce('sheet-missing', 'profile sheet banner: not found, that sheet keeps Discord\'s banner')
		}
	} catch (error) {
		noteError('find profile sheet banner', error)
	}

	// Names: the You bar, the member list and every row that shows a name ask these, not the user record
	try {
		let names: Any | undefined
		try {
			names = lookupModule(withProps('useName', 'getGlobalName'))[0] as Any | undefined
		} catch {
			// The next shape.
		}
		if (!names) {
			const holder = holders.useName ?? holders.getGlobalName ?? holders.getUserTag
			if (holder) names = holder.holder
		}
		namesModule = names
		const mine = (user: Any): Profile | null => {
			const profile = profileNow()
			if (!profile || !isMe(user?.id ?? user?.userId)) return null
			return profile
		}
		if (!attached.has('names') && names) {
			attached.add('names')
			for (const key of ['getName', 'useName']) {
				if (typeof names[key] !== 'function') continue
				undos.push(
					wrap(
						names,
						key,
						original =>
							function (this: Any, user: Any, ...rest: unknown[]) {
								const profile = mine(user)
								if (!profile) return original.call(this, user, ...rest)
								const name = profile.globalName || profile.username
								return name || original.call(this, user, ...rest)
							},
						'names',
					),
				)
			}
			if (typeof names.getGlobalName === 'function') {
				undos.push(
					wrap(
						names,
						'getGlobalName',
						original =>
							function (this: Any, user: Any, ...rest: unknown[]) {
								const profile = mine(user)
								if (profile?.globalName) return profile.globalName
								return original.call(this, user, ...rest)
							},
						'display name',
					),
				)
			}
			if (typeof names.getUserTag === 'function') {
				undos.push(
					wrap(
						names,
						'getUserTag',
						original =>
							function (this: Any, user: Any, ...rest: unknown[]) {
								const profile = mine(user)
								if (profile?.username) return profile.username
								return original.call(this, user, ...rest)
							},
						'username',
					),
				)
			}
		} else if (!attached.has('names')) {
			sayOnce('names-missing', 'names: not found, names keep Discord\'s')
		}
	} catch (error) {
		noteError('names', error)
	}

	// Discord's own reorder and hide calls: the order it works out is kept here, and our ids never reach its servers
	try {
		const orderModule = holders.setPendingBadgeDisplayOrder ?? lookupModule(withProps('setPendingBadgeDisplayOrder', 'setPendingBadgeVisibility'))[0]
		if (orderModule && !attached.has('badge order')) {
			attached.add('badge order')
			const holder = (holders.setPendingBadgeDisplayOrder?.holder ?? orderModule) as Any
			const orderKey = holders.setPendingBadgeDisplayOrder?.key ?? 'setPendingBadgeDisplayOrder'
			if (typeof holder?.[orderKey] === 'function') {
				undos.push(
					wrap(
						holder,
						orderKey,
						original =>
							function (this: Any, order: Any, ...rest: unknown[]) {
								if (!Array.isArray(order)) return original.call(this, order, ...rest)
								try {
									const id = myId()
									const keys = order
										.map((entry: Any) => String(entry?.id ?? entry?.badge_id ?? ''))
										.filter((value: string) => value.startsWith(PROFILE_BADGE_PREFIX))
										.map((value: string) => value.slice(PROFILE_BADGE_PREFIX.length))
									if (id && keys.length) saveLayout(id, { ...layoutOf(id), order: order.map((entry: Any) => badgeTypeId(String(entry?.id ?? entry?.badge_id ?? '').replace(PROFILE_BADGE_PREFIX, ''))) })
								} catch (error) {
									noteError('badge order', error)
								}
								// Discord only gets the badges it knows, in the order they now have
								const kept = order.filter((entry: Any) => !String(entry?.id ?? entry?.badge_id ?? '').startsWith(PROFILE_BADGE_PREFIX))
								return original.call(this, kept, ...rest)
							},
						'badge order',
					),
				)
				log('badge panel: reorder kept on this device')
			}
		}
	} catch (error) {
		noteError('find badge order', error)
	}

	// The badge row: Discord asks useBadges for a profile's badges and draws each from its icon hash. A badge of ours
	// carries its own picture, so the list is answered here and the picture handed to the component.
	try {
		const badges = holders.useBadges ?? (attached.has('badges') ? null : findBadgeHook())
		if (badges && !attached.has('badges')) {
			attached.add('badges')
			undos.push(
				wrap(
					badges.holder,
					badges.key,
					original =>
						function (this: Any, ...args: unknown[]) {
							const result = original.apply(this, args)
							try {
								// The hook is called with an object on some builds and with a bare id on others
								const who = args[0] as Any
								const id = typeof who === 'string' ? who : who?.userId ?? who?.id ?? who?.user?.id
								const profile = profileNow()
								if (!profile || !isMe(id) || !Array.isArray(result)) return result
								// Only a list that is badges at all: a function found by its source must never be answered
								// with something else entirely
								const looksLikeBadges = result.length === 0 || result.every((item: Any) => item && typeof item === 'object' && 'id' in item && ('description' in item || 'icon' in item))
								if (!looksLikeBadges) return result
								const ours = rowBadges()
								if (!ours || !ours.length) return result
								return ours
							} catch {
								return result
							}
						},
					'profile badges',
				),
			)
			log('profile badges: useBadges wrapped')
		} else if (!attached.has('badges')) {
			sayOnce('badges-missing', 'profile badges: useBadges not found, the profile record carries them')
		}
		const component = holders.ProfileBadge
		// The component that draws one badge, kept for the row we draw ourselves when Show all is on
		try {
			badgeComponentRef = component ? component.holder?.[component.key] : null
		} catch {
			badgeComponentRef = null
		}
		const runtime = holders.jsx
		if (runtime && !attached.has('badge picture')) {
			attached.add('badge picture')
			// The component's name is lost on a minified build: every element the app creates is checked instead
			// Everything the profile sheet draws that we own is recognised by a marker in the props we wrote ourselves:
			// our badge id, our banner marker, our decoration asset. Nothing else is touched, whatever its name.
			const check = (args: Any[]) => {
				try {
					const props = args[1]
					if (!props || typeof props !== 'object') return
					// Which element types the client hands his user to, once each: the drawer is one of these
					traceNameElement(args[0], props)
					// The client's own name component: a type named after a username, handed a userId and a username
					captureUsernameType(args[0], props)
					// An element this file built is never wrapped again: the marker first, the props object second
					if (props[OUR_ROW_MARK] === true) return
					if (ourRowProps && ourRowProps.has(props)) return
					const profile = profileNow()
					if (!profile) return
					const me = myId()
					const mine = (value: Any): boolean => {
						if (!value) return false
						if (typeof value === 'string') return isMe(value)
						return isMe(value.id ?? value.userId ?? value.user?.id)
					}
					// The overflow counter beside a badge row: Discord draws "+19" from a count it works out itself, so the
					// number it was handed is logged next to the length of the list the row got
					const overflowIn = (value: Any, depth = 0): number | undefined => {
						if (depth > 3) return undefined
						if (typeof value === 'string') {
							const match = /^\+(\d{1,4})$/.exec(value.trim())
							return match ? Number(match[1]) : undefined
						}
						if (typeof value === 'number') return undefined
						if (Array.isArray(value)) {
							for (const item of value) {
								const found = overflowIn(item, depth + 1)
								if (found !== undefined) return found
							}
							return undefined
						}
						if (value && typeof value === 'object' && value.props) return overflowIn(value.props.children, depth + 1)
						return undefined
					}
					const shownOverflow = overflowIn(props.children)
					if (shownOverflow !== undefined) {
						const ours = rowBadges()
						if (!overflowSaid) {
							overflowSaid = true
							log(`badge overflow: the element shows +${shownOverflow}; the row list is ${ours?.length ?? 'none'} long; badgeFlags ${String(profile.badges?.flags ?? 'none')}`)
						}
					}
					// A badge of ours, drawn from its own picture
					const badgePicture = (value: Any): string | undefined => {
						if (!value || typeof value !== 'object') return undefined
						const id = typeof value.id === 'string' ? value.id : ''
						if (!id.startsWith(PROFILE_BADGE_PREFIX)) return undefined
						const picture = value.iconSrc ?? value.simple_icon_url ?? value.simple_icon_raster_url
						return typeof picture === 'string' && picture.startsWith('https://') ? picture : undefined
					}
					const own = badgePicture(props) ?? badgePicture(props.badge) ?? badgePicture(props.item) ?? badgePicture(props.data)
					if (own && !props.source) {
						args[1] = { ...props, source: { uri: own } }
						return
					}
					let next: Any = props
					// The element that draws a user or a profile is handed ours instead of the record the server sent:
					// this is the route that does not need a module name, because it acts on the props being drawn
					if (props.user && mine(props.user) && typeof props.user === 'object') {
						next = { ...next, user: fakeUser(props.user, profile) }
					}
					if (props.author && typeof props.author === 'object' && mine(props.author)) {
						next = { ...next, author: fakeUser(props.author, profile) }
					}
					// An element that draws a styled name is handed the style itself, whichever prop it reads it from
					const wanted = profile.cosmetics
					if (wanted && (typeof wanted.nameFont === 'number' || typeof wanted.nameEffect === 'number')) {
						const style = {
							fontId: wanted.nameFont ?? 0,
							effectId: wanted.nameEffect ?? 0,
							colors: wanted.nameColors?.filter(value => typeof value === 'number') ?? [],
						}
						if ('displayNameStyles' in props) {
							next = { ...next, displayNameStyles: style }
							// The client is drawing a styled name right here: whatever component it hands that prop to is the
							// one that draws one, whatever it is called. Captured, so the editor can draw his name with it.
							captureNameDrawer(args[0], 'a displayNameStyles prop')
						}
						// The style may also travel inside the user or author record rather than as its own prop
						for (const holder of [props.user, props.author, props.profile?.user]) {
							try {
								if (holder && typeof holder === 'object' && ('displayNameStyles' in holder || 'displayNameStyle' in holder)) {
									captureNameDrawer(args[0], 'a style on the user record')
									break
								}
							} catch {
								// A record that cannot be read says nothing.
							}
						}
						if (props.displayNameStyle && typeof props.displayNameStyle === 'object') next = { ...next, displayNameStyle: style }
					}
					if (props.profile && typeof props.profile === 'object' && mine(props.profile.userId ?? props.profile.id ?? props.profile.user)) {
						next = { ...next, profile: fakeProfile(props.profile, profile) }
					}
					// The badge row: an element carrying the badge list and the catalogue together is the row itself, and its
					// own type is used to draw it again once per row. Same component, same props, one slice of badges each.
					if (settings().showAllBadges === true) {
						const typeName = typeof args[0] === 'string' ? args[0] : (args[0]?.displayName || args[0]?.name || '')
						const isRow = Array.isArray(props.catalogBadges) || /ProfileBadgeRows/i.test(String(typeName))
						if (isRow) {
							if (!rowTypeSaid) {
								rowTypeSaid = true
								log(`badge rows: the row type is ${typeShape(args[0])}`)
							}
							try {
								// The list to wrap is the one the row is handed below anyway: his own. The element the client
								// builds carries only the badges it would draw before the limit is lifted (six of twenty-four
								// in his log), so counting those says the list is short when it is not.
								const ours = mine(props.userId) ? rowBadges() : undefined
								const list = ours && ours.length > 1 ? ours : (Array.isArray(props.badges) ? props.badges : undefined)
								if (!list) {
									if (!rowSliceSaid) {
										rowSliceSaid = true
										log('badge rows: left alone, the element has no badges array')
									}
								} else {
									// One column per row, ever. The key is the user, the badge list and the width, not the element
									// object: the client builds a fresh one on every render, which is why every visit looked like a
									// new row and built another column. The same key is handed the first replacement and never
									// builds a second column, so a render storm cannot multiply the rows.
									const key = rowKey(props, list)
									const known = rowPlans?.get(key)
									if (known) {
										if (!rowKeySaid) {
											rowKeySaid = true
											log(`badge rows: the row ${key} came back; the first replacement was handed again, no second column`)
										}
										args[0] = View
										args[1] = known
										return
									}
									if (!rowChildrenSaid) {
										rowChildrenSaid = true
										log(`badge rows: the row element's own children: ${props.children === undefined ? 'none' : describeChildren(props.children)}`)
									}
									const plan = slicedRows(args[0], props, list, String(typeName || ''))
									if ('node' in plan) {
										if (!withinWrapBudget(String(typeName || 'unnamed'))) return
										args[0] = View
										args[1] = plan.node.props
										try {
											if (rowPlans && rowPlans.size < 64) rowPlans.set(key, plan.node.props)
										} catch {
											// The marker alone has to do.
										}
										if (!rowSliceSaid) {
											rowSliceSaid = true
											const from = list === ours
												? ` (his list; the element carried ${Array.isArray(props.badges) ? props.badges.length : 'none'})`
												: ''
											log(`badge rows: sliced ${list.length} badges${from} into rows of [${plan.rows.join(',')}] at ${Math.round(plan.width)} wide (raw ${plan.raw}, ${plan.rows[0]} per row)`)
										}
										return
									}
									if (!rowSliceSaid) {
										rowSliceSaid = true
										log(`badge rows: left alone, ${plan.reason}`)
									}
								}
							} catch (error) {
								noteError('badge rows: slice', error)
								if (!rowSliceSaid) {
									rowSliceSaid = true
									log(`badge rows: left alone, ${String((error as Any)?.message ?? error).slice(0, 60)}`)
								}
							}
						}
					}
					// The badge row: an element holding the badges of the account that is ours gets our list, and so does
					// one already carrying a badge of ours, which is how a row drawn without an id is recognised
					if (Array.isArray(props.badges)) {
						const carriesOurs = props.badges.some((entry: Any) => String(entry?.id ?? entry?.badge_id ?? '').startsWith(PROFILE_BADGE_PREFIX))
						const who = props.userId ?? props.user?.id ?? props.user ?? props.profile?.userId
						if (mine(props.userId) || (carriesOurs && (who === undefined || mine(who)))) {
							const ours = rowBadges()
							if (ours) {
								// A second element drawing our badges beside the row we slice would be the rows twice over, so the
								// one that receives them is named once, with whether it is allowed to wrap
								if (!rowHandedSaid) {
									rowHandedSaid = true
									const elementName = typeof args[0] === 'string' ? args[0] : (args[0]?.displayName || args[0]?.name || 'unnamed')
									log(`badge list: handed ${ours.length} badges to ${elementName} (wrap ${settings().showAllBadges === true ? 'on' : 'off'}, element carried ${props.badges.length})`)
								}
								// Exactly his list, never the catalogue mixed in, and the count and ids said once per draw
								next = { ...next, badges: ours }
								// With the switch on the row wraps onto more lines rather than running off the edge. Only the
								// style of the same element is changed: no type is swapped and no child is written.
								if (settings().showAllBadges === true) {
									const flat: Any = StyleSheet.flatten(props.style) ?? {}
									if (flat.flexDirection === 'row' && flat.flexWrap !== 'wrap') {
										next = { ...next, style: [props.style, { flexWrap: 'wrap', rowGap: 4, flexShrink: 1 }] }
									}
								}
								if (!rowPropsSaid) {
									rowPropsSaid = true
									log(`badge row props: ${Object.keys(props).slice(0, 24).join(',')}`)
								}
								if (!rowSaid) {
									rowSaid = true
									const ids = ours.map((entry: Any) => String(entry?.id ?? '')).join(',')
									log(`badge row: handed ${ours.length} badges (in ${props.badges.length}) for ${String(props.userId ?? 'no id').slice(0, 20)}; ids: ${ids}`)
								}
							}
						}
					}
					// A scroller, when one is reachable, is turned upright instead: same element, layout props only
					if (settings().showAllBadges === true) {
						const holds = holdsOurs(props.children) || holdsOurs(props.data) || holdsOurs(props.badges)
						// Anything that can scroll or clip: a scroller says so with `horizontal`, a list with its
						// content container, a virtualised list with `data`
						const scrollerish = props.horizontal === true || props.contentContainerStyle !== undefined || Array.isArray(props.data)
						if (holds && scrollerish && !scrollerFoundSaid) {
							scrollerFoundSaid = true
							log(`scroller: found, props ${Object.keys(props).slice(0, 16).join(',')}`)
						}
						if (holds && !scrollerish && !scrollerMissSaid) {
							scrollerMissSaid = true
							log(`scroller: not found, the row is ${Object.keys(props).slice(0, 16).join(',')}`)
						}
						// The measurement: what this element actually holds, so the next change is made on facts. One line for
						// the element that carries children, one for the element that carries the badge list
						if (holds && props.children !== undefined && !rowShapeSaid) {
							rowShapeSaid = true
							log(`badge row children: ${describeChildren(props.children)}`)
						}
						if (holds && Array.isArray(props.badges) && !rowPropSaid) {
							rowPropSaid = true
							log(`badge row prop list: ${props.badges.length} entries, first ${childShape(props.badges[0])}`)
						}
						if (holds && scrollerish) {
							next = {
								...next,
								horizontal: false,
								showsHorizontalScrollIndicator: false,
								contentContainerStyle: [props.contentContainerStyle, { flexWrap: 'wrap', flexDirection: 'row', rowGap: 4 }],
								style: [props.style, { flexWrap: 'wrap' }],
							}
						}
					}
					// The catalogue the edit screen lists: ours are owned there, and a badge of ours never appears a
					// second time as something to unlock
					if (Array.isArray(props.catalogBadges) && (mine(props.userId) || !props.userId)) {
						const ours = rowBadges() ?? []
						const ourNames = new Set(ours.map(entry => String(entry.name ?? entry.description ?? '').toLowerCase()))
						const kept = props.catalogBadges.filter((item: Any) => {
							if (!item || typeof item !== 'object') return true
							if (String(item.badge_id ?? item.id ?? '').startsWith(PROFILE_BADGE_PREFIX)) return false
							const name = String(item.name ?? item.description ?? '').toLowerCase()
							// A real badge he does not own that we stand in for is dropped rather than offered twice
							if (item.owned === false && ourNames.has(name)) return false
							return true
						})
						// Ours are added only when the catalogue does not already carry them: a list that grows by every
						// badge of ours is what made a count beside it read as a total he never set
						const alreadyThere = new Set(kept.map((item: Any) => String(item.name ?? item.description ?? '').toLowerCase()))
						const added = ours.filter((entry: Any) => !alreadyThere.has(String(entry.name ?? entry.description ?? '').toLowerCase()))
						next = { ...next, catalogBadges: [...kept, ...added] }
						if (!catalogSaid) {
							catalogSaid = true
							log(`badge catalogue: ${props.catalogBadges.length} in, ${kept.length + added.length} out, ${added.length} of ours added`)
						}
					}
					// The ring around the avatar: an element that takes a decoration at all is handed ours, whether or not
					// the one it was given was empty, which is what made it show on some screens and not others
					const worn = ringFrom(profile)
					const ringWho = props.userId ?? props.user?.id ?? props.user ?? props.profile?.userId
					if ('avatarDecoration' in props || 'avatarDecorationData' in props) censusDecoration(props)
					// Only an element that names him: an avatar that names nobody is not his to ring
					if (worn && ringWho !== undefined && mine(ringWho) && ('avatarDecoration' in props || 'avatarDecorationData' in props)) {
						// The sku the element already carries is kept and only the asset changes: a record with the asset in
						// its sku field is invalid, and Discord answered it by drawing its own real decoration instead
						const made = recordForHisAsset(worn.asset, worn.sku)
						const ring = made.record
						next = { ...next, avatarDecoration: ring, avatarDecorationData: ring }
						// Which element was handed the record: the props it carries are what tells his avatar apart from
						// every other surface that takes a decoration
						if (!recordSaid) {
							recordSaid = true
							log(`decoration record: replaced on ${Object.keys(props).slice(0, 16).join(',')} with ${ring.asset}/${String(ring.skuId ?? 'none')}`)
							log(`decoration record: handed asset=${ring.asset} sku=${String(ring.skuId ?? 'none')} (sku from ${made.from})`)
						}
						if (!drawnSaid.has('element')) {
							drawnSaid.add('element')
							log(`decoration drawn: element ${worn.asset}`)
						}
					}
					// Any picture of ours that Discord built from its own CDN is replaced at the element that draws it
					const source = next.source
					const uri = typeof source === 'string' ? source : typeof source?.uri === 'string' ? source.uri : ''
					if (uri && me) {
						if (uri.includes('/avatars/') && uri.includes(me) && profile.avatar) {
							next = { ...next, source: { ...(typeof source === 'object' ? source : {}), uri: profile.avatar } }
						} else if (uri.includes('/banners/') && uri.includes(me) && profile.banner) {
							next = { ...next, source: { ...(typeof source === 'object' ? source : {}), uri: profile.banner } }
						} else if (worn && /avatar-decoration|collectibles-shop/.test(uri)) {
							// Two ways to qualify: the element names him, or the decoration record it carries is his.
							// A shop tile carries no decoration record and another account's record names another asset.
							const byId = isHis(uri, props, me)
							const byRecord = !byId && recordNamesHis(props, worn)
							if (byId || byRecord) {
								if (!ringSaid.has('rewrite')) {
									ringSaid.add('rewrite')
									log(`decoration picture: replaced ${uri.slice(0, 60)} at ${Object.keys(props).slice(0, 14).join(',')} by ${byId ? 'the id' : 'the record'}`)
								}
								next = { ...next, source: { ...(typeof source === 'object' ? source : {}), uri: worn.url } }
							}
						}
					}
					// The banner element: the record's marker, with the picture saved here
					if (props.banner === CUSTOM_BANNER && profile.banner && !props.source) {
						next = { ...next, source: { uri: profile.banner } }
					}
					// His own decoration record: the picture inside it is Discord's to build from his real account, which has
					// no decoration, so the picture is handed over here - inside this element only
					if (worn && recordNamesHis(props, worn)) {
						walkStats = { visited: 0, images: 0, rewritten: 0 }
						const rewritten = rewriteChildren(next.children ?? props.children, worn.url)
						if (walkStats && !walkSaid) {
							walkSaid = true
							log(`decoration child walk: visited=${walkStats.visited} images=${walkStats.images} rewritten=${walkStats.rewritten}`)
						}
						if (rewritten !== undefined) next = { ...next, children: rewritten }
						// The edit sheet asks whether this decoration is the selected one, and his account never says so
						if ('isSelected' in props && props.isSelected !== true) next = { ...next, isSelected: true }
					}
					if (next !== props) args[1] = next
				} catch {
					// The element goes out as it was.
				}
			}
			for (const key of ['jsx', 'jsxs', 'jsxDEV']) {
				if (typeof runtime.holder?.[key] !== 'function') continue
				undos.push(
					wrap(
						runtime.holder,
						key,
						original =>
							function (this: Any, ...args: unknown[]) {
								check(args)
								return original.apply(this, args)
							},
						`badge picture (${key})`,
					),
				)
			}
			// React's own createElement draws the same tree on the screens that do not go through jsx
			try {
				const react = lookupModule(withProps('createElement'))[0] as Any | undefined
				if (react && typeof react.createElement === 'function') {
					undos.push(
						wrap(
							react,
							'createElement',
							original =>
								function (this: Any, ...args: unknown[]) {
									check(args)
									return (original as Any).apply(this, args)
								},
							'badge picture (createElement)',
						),
					)
				}
			} catch (error) {
				noteError('find createElement', error)
			}
			log('badge picture: drawn through the element creator')
		}
		if (component && !attached.has('badge picture')) {
			attached.add('badge picture')
			undos.push(
				wrap(
					component.holder,
					component.key,
					original =>
						function (this: Any, props: Any, ...rest: unknown[]) {
							let next = props
							try {
								if (props?.iconSrc && !props?.source) next = { ...props, source: { uri: props.iconSrc } }
							} catch {
								// The props stay as they are.
							}
							return original.call(this, next, ...rest)
						},
					'badge picture',
				),
			)
			log('badge picture: ProfileBadge wrapped')
		} else if (!attached.has('badge picture')) {
			sayOnce('badge-picture-missing', 'badge picture: ProfileBadge not found')
		}
		const ids = attached.has('badge ids') ? undefined : holders.resolveProfileBadgeId
		if (ids) {
			attached.add('badge ids')
			undos.push(
				wrap(
					ids.holder,
					ids.key,
					original =>
						function (this: Any, ...args: unknown[]) {
							// Our ids are strings Discord does not know: it must keep them as they are
							if (typeof args[0] === 'string' && args[0].startsWith(PROFILE_BADGE_PREFIX)) return args[0]
							return original.apply(this, args)
						},
					'badge ids',
				),
			)
		}
	} catch (error) {
		noteError('badge row', error)
	}

	// By name first, which initializes the module that carries it: the picture and the ring are wrapped at start, not when
	// some screen happens to need them. The scan below still runs, so nothing the client adds later is missed.
	try {
		attachNamedExports(undos)
	} catch (error) {
		noteError('named exports', error)
	}

	// Every entry point the registry carries that can answer a decoration is wrapped, not only the one name we knew
	const decorationCount = attachDecorationPatches(undos)
	if (decorationCount > 0) {
		attached.add('decoration')
		// A picture built before the link was wrapped stays built: the draw that made 1.0.81 alternate was the order of
		// these two, so the draw is asked for once more now that the link is ours, after any cache is cleared
		if (!decorationRedrawSaid) {
			decorationRedrawSaid = true
			setTimeout(() => {
				try {
					clearDecorationCaches('links attached')
					bumpVersion()
					redraw()
					log('decoration links: attached, a fresh draw asked for')
				} catch (error) {
					noteError('decoration redraw', error)
				}
			}, 0)
		}
	} else if (!attached.has('decoration')) {
		sayOnce('decoration-missing', 'decoration links: not found, the decoration keeps Discord\'s picture')
	}

	attachAvatarPatches(undos, holders)

	// The block is printed once, by a pass that both attached something and could see the modules:
	// a pass that attaches while the registry is still empty describes nothing, so the next pass prints instead.
	if (attached.size > attachedBefore) sawAttach = true
	if (sawAttach && surfacesModules > 0 && !surfacesSaid) saySurfaces()

	// What is still missing, so the caller knows whether another pass is worth it
	let missing = 0
	for (const name of ['banner', 'sheet banner', 'names', 'badges', 'badge picture', 'decoration', 'avatar', 'avatar proto']) {
		if (!attached.has(name)) missing++
	}
	return missing
}

export function installRenderPatches(cleanup: (undo: () => void) => void): void {
	const undos: Array<(() => void) | null> = []

	// Discord draws six badges on a profile because of one constant. It is read through a getter, so the row can be
	// asked for all of them while the switch is on and for six while it is off, without touching any element.
	try {
		getModules(
			withProps('MAX_DISPLAYED_PROFILE_BADGES', 'getProfileBadgeIconUrl'),
			(module: Any) => {
				try {
					// Every module is handed over, not only the matching one: the others are passed by
					if (!module || typeof module !== 'object' || module.MAX_DISPLAYED_PROFILE_BADGES === undefined) return
					const descriptor = Object.getOwnPropertyDescriptor(module, 'MAX_DISPLAYED_PROFILE_BADGES')
					if (!descriptor || descriptor.configurable === false) {
						log('badges: show all, the badge limit is not writable on this build')
						return
					}
					const original = module.MAX_DISPLAYED_PROFILE_BADGES
					Object.defineProperty(module, 'MAX_DISPLAYED_PROFILE_BADGES', {
						configurable: true,
						enumerable: descriptor.enumerable,
						get: () => (settings().showAllBadges === true ? Number.MAX_SAFE_INTEGER : original),
					})
					undos.push(() => Object.defineProperty(module, 'MAX_DISPLAYED_PROFILE_BADGES', descriptor))
					log(`badges: show all lifts the badge limit from ${String(original)}`)
				} catch (error) {
					noteError('badges: show all', error)
				}
			},
		)
	} catch (error) {
		noteError('badges: show all', error)
	}

	const users = findStore('UserStore', ['getUser', 'getUsers'])
	if (users) {
		undos.push(
			wrap(
				users,
				'getUser',
				original =>
					function (this: Any, id: string, ...rest: unknown[]) {
						const user = original.call(this, id, ...rest)
						const profile = profileNow()
						if (!profile || !isMe(id) || !user) return user
						try {
							noteAnswered('user', id)
							return fakeUser(user, profile)
						} catch (error) {
							noteError('draw user', error)
							return user
						}
					},
				'UserStore',
			),
		)
	} else {
		log('UserStore: not found, names and avatars stay as they are')
	}

	if (users && installEditLookGuard(undos)) {
		// Always, on every screen: the You bar draws its own name from this record, and only the save is guarded
		undos.push(
			wrap(
				users,
				'getCurrentUser',
				original =>
					function (this: Any, ...rest: unknown[]) {
						const user = original.call(this, ...rest)
						if (user) realUser = user
						try {
							const profile = profileNow()
							if (!profile || !user) return user
							return fakeUser(user, profile)
						} catch (error) {
							noteError('draw current user', error)
							return user
						}
					},
				'UserStore',
			),
		)
	}

	const profiles = findStore('UserProfileStore', ['getUserProfile'])
	if (profiles) {
		undos.push(
			wrap(
				profiles,
				'getUserProfile',
				original =>
					function (this: Any, id: string, ...rest: unknown[]) {
						const record = original.call(this, id, ...rest)
						const profile = profileNow()
						if (!profile || !isMe(id) || !record) return record
						try {
							noteAnswered('profile', id)
							return fakeProfile(record, profile)
						} catch (error) {
							noteError('draw profile', error)
							return record
						}
					},
				'UserProfileStore',
			),
		)
		if (typeof (profiles as Any).getGuildMemberProfile === 'function') {
			undos.push(
				wrap(
					profiles,
					'getGuildMemberProfile',
					original =>
						function (this: Any, id: string, ...rest: unknown[]) {
							const record = original.call(this, id, ...rest)
							const profile = profileNow()
							if (!profile || !isMe(id) || !record) return record
							try {
								noteAnswered('member profile', id)
								return fakeProfile(record, profile)
							} catch (error) {
								noteError('draw member profile', error)
								return record
							}
						},
					'guild member profile',
				),
			)
		} else {
			log('guild member profile: not found, the sheet opened from a server keeps Discord\'s')
		}
	} else {
		log('UserProfileStore: not found, bio and colours stay as they are')
	}


	// Attached now, and again until every module has appeared: this registry fills long after the plugin starts, and until
	// this pass has run the avatar and decoration wrappers are not in place, so a screen that drew before it has nothing.
	// It keeps trying on its own from here, without waiting for a screen to open, and says which surfaces are still out.
	let lateAttempts = 0
	let lateTimer: any = null
	let lateSaid = ''
	const SURFACE_NAMES = ['banner', 'sheet banner', 'names', 'badges', 'badge picture', 'decoration', 'avatar', 'avatar proto']
	const sayLate = () => {
		const have = SURFACE_NAMES.filter(name => attached.has(name))
		const out = SURFACE_NAMES.filter(name => !attached.has(name))
		const line = `surfaces: attached=${have.join(',') || 'none'} missing=${out.join(',') || 'none'} (pass ${lateAttempts})`
		// Said when the state changed, so the log carries it without a line for every pass
		if (line === lateSaid) return
		lateSaid = line
		log(line)
	}
	const runLate = () => {
		lateAttempts++
		let missing = 0
		const before = attached.size
		try {
			missing = attachModulePatches(undos)
		} catch (error) {
			noteError('late patches', error)
		}
		try {
			sayLate()
		} catch {
			// The status line never stops the pass.
		}
		try {
			sayNameRenderer()
		} catch {
			// The line is a diagnostic and never stops the pass.
		}
		// A wrap that lands after the screen drew takes effect on the next draw, so one is asked for here
		if (attached.size > before) {
			const fresh = [...attached].join(', ')
			// Every attach is followed by a draw, and the log says so: a wrap that lands after the screen painted is
			// otherwise invisible until something else redraws it
			setTimeout(() => {
				try {
					// Anything drawn before the wrap landed was built from the unwrapped answer: the version moves so
					// every cached fake is rebuilt, then the surfaces are asked to draw again
					bumpVersion()
					redraw()
					log(`redraw after attach: ${fresh}`)
				} catch (error) {
					noteError('redraw after attach', error)
				}
			}, 0)
		}
		if (missing > 0 && lateAttempts < 60) {
			lateTimer = setTimeout(runLate, lateAttempts < 20 ? 800 : 2000)
		} else if (missing > 0) {
			// Nothing ever attached: one block, from the last attempt, so the count is there either way
			saySurfaces()
		}
	}
	runLate()
	cleanup(() => {
		if (lateTimer) clearTimeout(lateTimer)
	})

	// The account's age is worked out from its id, so the chosen date is
	// answered here: only for the signed-in account's own id.
	let snowflakes: Any | undefined
	try {
		snowflakes = lookupModule(withProps('extractTimestamp'))[0] as Any | undefined
	} catch (error) {
		noteError('find account age', error)
	}
	if (snowflakes) {
		undos.push(
			wrap(
				snowflakes,
				'extractTimestamp',
				original =>
					function (this: Any, id: string, ...rest: unknown[]) {
						const profile = profileNow()
						if (profile?.createdAt && isMe(id)) {
							const time = Date.parse(`${profile.createdAt}T12:00:00.000Z`)
							if (Number.isFinite(time)) return time
						}
						return original.call(this, id, ...rest)
					},
				'account age',
			),
		)
	} else {
		log('account age: not found, the creation date stays Discord\'s')
	}

	// The badge directory fills a few seconds after the app starts. Until it does, badges are left alone; the moment
	// it answers, every drawn profile is rebuilt with them.
	let directoryWaits = 0
	const directoryTimer = setInterval(() => {
		directoryWaits++
		try {
			const entries = directoryEntries()
			if (entries.length) {
				clearInterval(directoryTimer)
				log(`badge directory ready: ${entries.length} entries after ${directoryWaits * 3}s, redrawing`)
				bumpVersion()
				redraw()
			} else if (directoryWaits >= 20) {
				// Bounded: the row draws from his own list either way, so a directory that never arrives stops here
				clearInterval(directoryTimer)
				log('badge directory: not there after 60s, the row draws from the saved list')
			}
		} catch (error) {
			noteError('badge directory wait', error)
		}
	}, 3000)
	cleanup(() => clearInterval(directoryTimer))

	cleanup(() => {
		for (const undo of undos) {
			try {
				undo?.()
			} catch {
				// Already gone.
			}
		}
		log('patches removed')
	})
}

/** Makes Discord draw the signed-in user again after a save. */
/** The badges the row draws, by key and label, in the order it draws them: what the editor reorders */
export function badgeOrderEntries(profile: Profile): Array<{ key: string; label: string; }> {
	const list = badgeList(profile) ?? []
	return list.map(entry => ({
		key: String(entry.id ?? '').replace(PROFILE_BADGE_PREFIX, ''),
		label: String(entry.name ?? entry.description ?? entry.id ?? ''),
	})).filter(entry => !!entry.key)
}

/**
 * Discord's own badge panel ("Customize your badges") lists the badges it knows. Our badges are registered with it so
 * the panel can reorder and hide the ones he actually set, instead of listing Discord's own and offering them again as
 * unlockable.
 */
let badgePanelStarted = false
function refreshManagedBadges(): void {
	try {
		if (!badgePanelStarted) {
			badgePanelStarted = true
			startBadgeManagement({
				currentUser: () => myId(),
				saveLayout: layout => {
					const id = myId()
					if (id) saveLayout(id, layout)
				},
			})
		}
		// Every draw, not only the first: the order he moves in our own screen is read here, and a layout that was
		// loaded once left the row drawing the order it had when the app started
		setBadgeLayout(layoutOf(myId()))
		const profile = profileNow()
		const list = profile ? badgeList(profile) ?? [] : []
		setManagedBadges(list.map(entry => ({
			key: String(entry.id ?? '').replace(PROFILE_BADGE_PREFIX, ''),
			label: String(entry.name ?? entry.description ?? ''),
			icon: String(entry.iconSrc ?? entry.simple_icon_url ?? ''),
		})).filter(badge => !!badge.key && !!badge.icon))
	} catch (error) {
		noteError('badge panel', error)
	}
}

/**
 * The name the client itself holds for the signed-in account, so a preview can show his real name rather than one we keep.
 */
export function currentUserName(): string | undefined {
	try {
		const user = (Stores as Any)?.UserStore?.getCurrentUser?.() as Any
		const name = user?.globalName ?? user?.displayName ?? user?.username
		return typeof name === 'string' && name ? name : undefined
	} catch {
		return undefined
	}
}

/** The client's own name component, found by name: the one that draws a display name style the way the app does */
const nameComponents: Array<{ label: string; fn: Any; }> = []
let sourceExamined = 0
let nameComponentsWalked = false
let nameComponentSaid = false
/** The component the client itself hands a displayNameStyles prop to: the one it draws a styled name with */
let capturedNameComponent: Any
/**
 * The client's own name component: the one that takes a userId and a username and works the style out from the record
 * by id. That is the whole point of using it - it is Discord drawing the name, with the record our own patch supplies.
 */
let usernameType: Any
let usernameSaid = false
let usernameLookedUp = false
let previewStyleSaid = -1
/** What the editor's preview is drawing right now: the name he typed and the style he is picking, before either is saved */
let previewLook: { name?: string; style?: Any; } | null = null
let previewLookStamp = 0
/** Types that carry a name string but are not a name: what broke 1.0.126 when it drew one of them */
const REFUSED_TYPES = /^(PortalHost|Screen|NavTTIView|TableRowIcon|BaseChannelName)$/i
const REFUSED_PROPS = ['children', 'render', 'navigation', 'route', 'options', 'childNodes', 'definition']
/** The module the client's own name helpers live in, kept so the diagnostics can read all of its exports */
let namesModule: Any
/** One line per element type that carries his user: the log that names the drawer */
const tracedNameTypes = new Set<Any>()
let tracedNameLines = 0
let nameDiagnosticsSaid = false
/** Told when that capture lands, so an editor that is already open redraws its preview instead of waiting for a reopen */
const nameDrawerListeners = new Set<() => void>()

export function onNameDrawerCaptured(listener: () => void): () => void {
	try {
		nameDrawerListeners.add(listener)
	} catch {
		// A listener that cannot be kept is a preview that waits for the next open.
	}
	return () => {
		try {
			nameDrawerListeners.delete(listener)
		} catch {
			// Nothing to remove.
		}
	}
}

function captureNameDrawer(type: Any, why: string): void {
	if (capturedNameComponent || typeof type !== 'function') return
	capturedNameComponent = type
	try {
		log(`name preview: captured the client's drawer, redrawing (${why}: ${String((type as Any).displayName || (type as Any).name || 'an unnamed component')})`)
	} catch {
		// The name is only for the log.
	}
	for (const listener of [...nameDrawerListeners]) {
		try {
			listener()
		} catch (error) {
			noteError('name preview listener', error)
		}
	}
}

/** The shapes a component is carried in: a bare function, a class, or a memo/forwardRef object around one */
function componentShapes(value: Any, label = '', depth = 0): Array<{ label: string; value: Any; }> {
	if (!value || depth > 2) return []
	if (typeof value === 'function') {
		const own = String(value.displayName || value.name || label || 'an unnamed component')
		const isClass = !!(value.prototype && typeof value.prototype.render === 'function')
		return [{ label: isClass ? `${own} (class)` : own, value }]
	}
	if (typeof value === 'object') {
		const wrapped = typeof value.displayName === 'string' && value.displayName ? value.displayName : label
		if (typeof (value as Any).$$typeof === 'symbol' && (value as Any).type) return componentShapes((value as Any).type, wrapped, depth + 1)
		if (typeof (value as Any).$$typeof === 'symbol' && (value as Any).render) return componentShapes((value as Any).render, wrapped, depth + 1)
	}
	return []
}

/** The style a record carries, whichever spelling this build uses */
const STYLE_SPELLINGS = ['displayNameStyles', 'displayNameStyle', 'nameStyle', 'nameStyles', 'name_styles', 'display_name_styles']
function styleIn(record: Any): Any | undefined {
	try {
		if (!record || typeof record !== 'object') return undefined
		for (const key of STYLE_SPELLINGS) {
			const value = record[key]
			if (value && typeof value === 'object' && (typeof value.fontId === 'number' || typeof value.effectId === 'number')) return value
		}
	} catch {
		// A record that cannot be read carries nothing.
	}
	return undefined
}

/**
 * One line per element type the client draws that carries his user, with the keys it was handed: the name drawer is
 * the one whose props look like a name, and this is the log that says which type that is. Once per type, never per frame.
 */
function traceNameElement(type: Any, props: Any): void {
	if (!type || tracedNameLines >= 15) return
	try {
		const user = props?.user ?? props?.author ?? props?.profile?.user ?? props?.member?.user
		if (!user || typeof user !== 'object' || !isMe(user.id ?? user.userId)) return
		if (tracedNameTypes.has(type)) return
		tracedNameTypes.add(type)
		tracedNameLines++
		const label = String(type.displayName || type.name || 'an unnamed component')
		const keys = Object.keys(props).slice(0, 10).join(',')
		const where = styleIn(props) ? 'prop' : styleIn(user) ? 'user' : 'none'
		log(`name element: ${label} props=${keys} style=${where}`)
	} catch {
		// A trace that cannot be written says nothing about the drawing.
	}
}

/**
 * The four answers that name the client's own name drawer, once, short enough to paste: the exports of the module the
 * name helpers live in, whether a function's own source is readable at all on this build, every export named after a
 * name with memo and forwardRef unwrapped, and (from the element hook) one line per element type that carries his user.
 */
export function logNameDiagnostics(): void {
	if (nameDiagnosticsSaid) return
	nameDiagnosticsSaid = true
	try {
		const keys = namesModule && typeof namesModule === 'object' ? Object.keys(namesModule) : []
		log(`name diagnostics: module keys ${keys.length ? keys.slice(0, 40).join(',') : 'none'}`)
	} catch {
		log('name diagnostics: module keys unreadable')
	}
	try {
		const probe = [namesModule?.useName, namesModule?.getName, namesModule?.getGlobalName].find(value => typeof value === 'function') as Any
		const source = probe ? String(probe) : ''
		const first = source.replace(/\s+/g, ' ').slice(0, 60)
		log(`name diagnostics: source len=${source.length} first=${first || 'nothing'}`)
	} catch {
		log('name diagnostics: source unreadable')
	}
	try {
		const seen = new Set<Any>()
		let lines = 0
		for (const [exports] of lookupModules(() => true) as unknown as Array<[Any, number]>) {
			for (const holder of [exports, (exports as Any)?.default]) {
				if (!holder || typeof holder !== 'object') continue
				for (const key of Object.keys(holder)) {
					for (const shape of componentShapes(holder[key])) {
						if (seen.has(shape.value)) continue
						if (!/name/i.test(key) && !/name/i.test(shape.label)) continue
						seen.add(shape.value)
						if (lines >= 20) continue
						lines++
						log(`name candidate: ${shape.label} key=${key} module=${Object.keys(holder).slice(0, 8).join(',')}`)
					}
				}
			}
			if (lines >= 20) break
		}
		if (!lines) log('name candidate: none, no export in the registry is named after a name')
	} catch (error) {
		noteError('name diagnostics', error)
	}
}

function labelOf(type: Any): string {
	try {
		return String((type as Any)?.displayName || (type as Any)?.name || '')
	} catch {
		return ''
	}
}

/** What React can render: a function, or the memo/forwardRef object around one */
function renderableType(type: Any): Any {
	if (typeof type === 'function') return type
	if (type && typeof type === 'object' && typeof (type as Any).$$typeof === 'symbol') {
		if (typeof (type as Any).type === 'function' || typeof (type as Any).render === 'function') return type
	}
	return undefined
}

function tellNameDrawer(): void {
	for (const listener of [...nameDrawerListeners]) {
		try {
			listener()
		} catch (error) {
			noteError('name preview listener', error)
		}
	}
}

/**
 * The client's own name component, taken from an element it built itself: a type named after a username that was handed
 * a userId and a username string, and nothing a screen, a portal or a row would carry. Verified by its props, not guessed.
 */
function captureUsernameType(type: Any, props: Any): void {
	if (usernameType || !type || !props || typeof props !== 'object') return
	try {
		const label = labelOf(type)
		if (!/username/i.test(label) || REFUSED_TYPES.test(label)) return
		for (const key of REFUSED_PROPS) if (key in props) return
		if (typeof (props as Any).userId !== 'string' || typeof (props as Any).username !== 'string') return
		const renderable = renderableType(type)
		if (!renderable) return
		usernameType = renderable
		log(`name preview: the client's name component is ${label} (handed userId and username)`)
		tellNameDrawer()
	} catch {
		// An element that cannot be read says nothing about the name.
	}
}

/** The same component when no element has been seen yet: looked up by its name across the registry */
function findUsernameType(): Any | undefined {
	if (usernameType) return usernameType
	// One walk of the registry per run: a preview that redraws must not scan it again
	if (usernameLookedUp) return undefined
	usernameLookedUp = true
	let found: Any
	try {
		for (const [exports] of lookupModules(() => true) as unknown as Array<[Any, number]>) {
			for (const holder of [exports, (exports as Any)?.default]) {
				if (!holder || typeof holder !== 'object') continue
				for (const key of Object.keys(holder)) {
					for (const shape of componentShapes(holder[key], key)) {
						if (!/username/i.test(shape.label) || REFUSED_TYPES.test(shape.label)) continue
						found = renderableType(shape.value) ?? shape.value
						break
					}
					if (found) break
				}
				if (found) break
			}
			if (found) break
		}
	} catch (error) {
		noteError('name component lookup', error)
	}
	if (found) {
		usernameType = found
		log(`name preview: the client's name component is ${labelOf(found) || 'unnamed'} (found in the registry by its name)`)
	}
	return found
}

function findNameComponent(): Any | undefined {
	if (!nameComponentsWalked) {
		nameComponentsWalked = true
		try {
			walkAll((exports: Any) => {
				try {
					if (!exports || (typeof exports !== 'object' && typeof exports !== 'function')) return true
					const fallback = exports?.default
					const keys = new Set<string>(Object.keys(exports))
					if (fallback && (typeof fallback === 'object' || typeof fallback === 'function')) {
						for (const key of Object.keys(fallback)) keys.add(key)
					}
					for (const key of keys) {
						const holder = typeof exports[key] === 'function' ? exports : typeof fallback?.[key] === 'function' ? fallback : undefined
						if (!holder) continue
						const fn = holder[key]
						if (typeof fn !== 'function') continue
						const label = String(fn.name || key)
						const named = /^(Name|DisplayName|StyledName|UserName|NameText|DisplayNameText)$/.test(label) || /^(Name|DisplayName|StyledName)$/.test(key)
						// The name style lives in displayNameStyles, so a component whose own source mentions it is a name
						// drawer whatever it is called - the name search found nothing on his build
						let bySource = false
						if (!named) {
							sourceExamined++
							let source = ''
							try {
								source = String(fn).slice(0, 6000)
							} catch {
								source = ''
							}
							// The style object's own fields are what such a component must read, so fontId with effectId or
							// colors counts too, not only the field name itself
							const styles = /displayNameStyles/.test(source) || (/fontId/.test(source) && /effectId|colors/.test(source))
							bySource = styles && /createElement|_jsx|jsx\(|props\.children|React\./.test(source)
						}
						if (!named && !bySource) continue
						if (nameComponents.some(entry => entry.label === label)) continue
						nameComponents.push({ label: `${label}${named ? '' : ' (by source)'}`, fn })
					}
				} catch {
					// One module that cannot be read says nothing about the rest.
				}
				return true
			})
		} catch (error) {
			noteError('name component search', error)
		}
	}
	const found = capturedNameComponent ?? nameComponents[0]?.fn
	if (!nameComponentSaid) {
		nameComponentSaid = true
		log(found
			? `name preview: drawing with ${capturedNameComponent ? 'the component the client draws a styled name with' : `the client's own ${nameComponents[0].label}`} (${nameComponents.length} found, ${sourceExamined} functions examined by source)`
			: `name preview: no client name component found, the preview stays ours (${sourceExamined} functions examined by source, ${nameComponents.length} candidates)`)
	}
	return found
}

/**
 * His name, drawn by the client's own name component with the style being edited: what the editor shows is then what the
 * app draws, rather than our imitation of it. Returns nothing when the client carries no such component.
 */
export function styledNameElement(style: Any, name: string): Any | undefined {
	try {
		// The client's own name component, drawn the way the client draws it: his id and the name he typed. It reads the
		// style off the record by id, and the record our UserStore patch answers with carries the pick being edited.
		const drawer = findUsernameType()
		if (drawer) {
			const id = myId() ?? ''
			const picked = previewLook?.style
			if (!usernameSaid) {
				usernameSaid = true
				log(`name preview: drew with ${labelOf(drawer) || 'the client name component'} for userId ${id}`)
			}
			// The style the drawer is handed, once per pick, so the log says what it was given
			if (previewStyleSaid !== previewLookStamp) {
				previewStyleSaid = previewLookStamp
				log(`name preview: handed the drawer ${picked ? JSON.stringify({ fontId: picked.fontId, effectId: picked.effectId, colors: picked.colors }) : 'no style'}`)
			}
			// A fresh mount for every pick: a component that works its style out once would otherwise keep the old font
			// The chevron the client puts beside a name in a header is turned off here, and the tag is off in the record
			return createElement(drawer, {
				userId: id,
				username: name,
				key: `name-${previewLookStamp}`,
				// Every name the arrow beside a name could have, all off at once: we cannot read the component's props
				disableArrow: true,
				showChevron: false,
				hideChevron: true,
				arrow: false,
				showArrow: false,
				hideArrow: true,
				withArrow: false,
				isArrowVisible: false,
				displayNameStyles: picked,
				displayNameStyle: picked,
				fontId: picked?.fontId,
				effectId: picked?.effectId,
			} as Any)
		}
		const component = findNameComponent()
		if (!component) return undefined
		const base = (Stores as Any)?.UserStore?.getCurrentUser?.() as Any
		const user = base && typeof base === 'object' ? { ...base, globalName: name, displayName: name, displayNameStyles: style } : { globalName: name, displayName: name, username: name, displayNameStyles: style }
		// Every prop name a name component might read is offered: a component ignores the ones it does not know
		return createElement(component, { user, displayNameStyles: style, displayNameStyle: style, name, children: name } as Any)
	} catch (error) {
		noteError('name preview element', error)
		return undefined
	}
}

/**
 * The record the preview is handed: a copy of the record getUser answers with for his id, so it carries his real avatar,
 * his decoration, his banner and his badges, with only the name he typed and the style he is picking changed. It is given
 * to the preview's element and to nothing else - nothing is installed on the store, so no other surface can see it.
 */
function previewUser(style: Any, name: string): Any {
	let base: Any
	try {
		base = (Stores as Any)?.UserStore?.getUser?.(myId()) ?? (Stores as Any)?.UserStore?.getCurrentUser?.()
	} catch {
		base = undefined
	}
	const copy = base && typeof base === 'object' ? { ...base } : { id: myId() }
	try {
		copy.globalName = name
		copy.displayName = name
		copy.displayNameStyles = style
		for (const key of ['primaryGuild', 'primary_guild', 'clan', 'guildTag', 'guild_tag', 'guildId', 'guild_id']) delete copy[key]
	} catch {
		// A record that will not take the change is still his real record.
	}
	return copy
}

/**
 * The editor tells the drawing side what its preview is showing: the name typed in the box and the style being picked.
 * The client's own name component reads the record by id, so the record is where the pick has to be while it is drawn.
 */
export function setPreviewLook(name: string | undefined, style: Any | undefined): void {
	// The style as it is handed to the client's own component: the numbers under every spelling, the names beside them for
	// a component that takes a family straight, and a second colour that can be seen instead of the black one it may hold
	const handed = style
		? {
			...style,
			colors: visibleStyleColours(style.effectId, style.colors),
			font_id: style.fontId,
			font: fontNameOf(style.fontId),
			fontFamily: fontNameOf(style.fontId),
			font_family: fontNameOf(style.fontId),
			effect_id: style.effectId,
			effect: effectNameOf(style.effectId),
			effectName: effectNameOf(style.effectId),
		}
		: style
	const next = name || handed ? { name, style: handed } : null
	previewLook = next
	previewLookStamp++
	try {
		;(Stores as Any)?.UserStore?.emitChange?.()
	} catch {
		// A store that will not redraw catches up on the next change.
	}
}

export function redraw(): void {
	// A new draw logs the row's list again, so the log shows the count on every screen that drew
	rowSaid = false
	overflowSaid = false
	catalogSaid = false
	rowPropsSaid = false
	scrollerFoundSaid = false
	scrollerMissSaid = false
	rowShapeSaid = false
	rowPropSaid = false
	rowSliceSaid = false
	refreshManagedBadges()
	for (const name of ['UserStore', 'UserProfileStore']) {
		try {
			const store = (Stores as Any)?.[name]
			store?.emitChange?.()
		} catch (error) {
			noteError(`redraw ${name}`, error)
		}
	}
}
