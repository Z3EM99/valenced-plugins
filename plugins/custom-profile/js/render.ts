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
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import {
	dataVersion,
	hasAnything,
	myId,
	rememberBadge,
	settings,
	type Profile,
} from './store'

type Any = Record<string, any>

/** Clones, one per source object, so React sees the same object while nothing changed. */
const userCache = new WeakMap<object, { version: number; fake: Any }>()
const profileCache = new WeakMap<object, { version: number; fake: Any }>()

function profileNow(): Profile | null {
	try {
		const { enabled, profile } = settings()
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
 * The badges as Discord's own list of them: each one needs an id and the
 * picture Discord draws it with. Ids are ours; the picture is Discord's, so a
 * badge it does not know is passed with its id and description only.
 */
function badgeList(profile: Profile): Any[] | undefined {
	const badges = profile.badges
	if (!badges) return undefined
	const chosen = badges.chosen ?? []
	if (chosen.length) {
		return chosen
			.filter(badge => typeof badge?.url === 'string' && badge.url.startsWith('https://'))
			.map(badge => ({
				id: badge.id,
				description: badge.description ?? badge.id,
				icon: badge.icon ?? '',
				simple_icon_url: badge.url,
			}))
	}
	const list: Any[] = []
	if (typeof badges.nitroLevel === 'number' && badges.nitroLevel >= 0) {
		list.push({ id: 'premium', description: `Nitro ${badges.nitroLevel}` })
	}
	if (badges.oldName) {
		list.push({ id: 'legacy_username', description: `Originally known as ${badges.oldName}` })
	}
	if (typeof badges.giftTier === 'number' && badges.giftTier >= 0) {
		list.push({ id: 'gifting', description: `Gift tier ${badges.giftTier}` })
	}
	if (typeof badges.boostMonths === 'number' && badges.boostMonths >= 0) {
		list.push({ id: 'premium_guild_since', description: `Boosting for ${badges.boostMonths} months` })
	}
	for (const id of badges.customIds ?? []) {
		if (typeof id === 'string' && id) list.push({ id, description: id })
	}
	for (const [key, tier] of Object.entries(badges.tiered ?? {})) {
		list.push({ id: key, description: `${key} ${tier}` })
	}
	return list.length ? list : undefined
}

/**
 * Keeps the picture of every badge the client has already been given. Discord
 * puts the link on the badge itself, so this is how the picker gets art without
 * any asset registry.
 */
function collectBadges(record: Any): void {
	try {
		const list = record?.badges
		if (!Array.isArray(list)) return
		for (const badge of list) {
			const id = badge?.id
			const url = badge?.simple_icon_url
			if (typeof id === 'string' && typeof url === 'string' && url.startsWith('https://')) {
				rememberBadge(id, {
					description: typeof badge.description === 'string' ? badge.description : undefined,
					url,
					icon: typeof badge.icon === 'string' ? badge.icon : undefined,
				})
			}
		}
	} catch {
		// A profile without badges is the normal case.
	}
}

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
	const fake = withOverrides(user, overrides)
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
	if (profile.banner) overrides.banner = profile.banner
	if (profile.createdAt) overrides.createdAt = `${profile.createdAt}T00:00:00.000Z`

	const badges = badgeList(profile)
	if (badges) overrides.badges = badges

	const shop = profile.cosmetics
	if (shop) {
		if (shop.decoration) {
			overrides.avatarDecorationData = { asset: shop.decoration, skuId: shop.decoration }
			overrides.avatarDecoration = shop.decoration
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
		if (typeof shop.nameFont === 'number' || typeof shop.nameEffect === 'number') {
			overrides.displayNameStyles = {
				fontId: shop.nameFont ?? 0,
				effectId: shop.nameEffect ?? 0,
				colors: shop.nameColors?.filter(value => typeof value === 'number') ?? [],
			}
		}
	}

	const fake = withOverrides(record, overrides)
	profileCache.set(record, { version: dataVersion(), fake })
	return fake
}

/** Whether the id passed to a lookup is the signed-in account. */
function isMe(id: unknown): boolean {
	const mine = myId()
	return typeof id === 'string' && !!mine && id === mine
}

export function installRenderPatches(cleanup: (undo: () => void) => void): void {
	const undos: Array<(() => void) | null> = []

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

	const profiles = findStore('UserProfileStore', ['getUserProfile'])
	if (profiles) {
		undos.push(
			wrap(
				profiles,
				'getUserProfile',
				original =>
					function (this: Any, id: string, ...rest: unknown[]) {
						const record = original.call(this, id, ...rest)
						collectBadges(record)
						const profile = profileNow()
						if (!profile || !isMe(id) || !record) return record
						try {
							return fakeProfile(record, profile)
						} catch (error) {
							noteError('draw profile', error)
							return record
						}
					},
				'UserProfileStore',
			),
		)
	} else {
		log('UserProfileStore: not found, bio and colours stay as they are')
	}

	// The avatar link is built in its own module on this build; wrapping it as
	// well covers the places that ask for a link instead of a user.
	let icons: Any | undefined
	try {
		icons = lookupModule(withProps('getUserAvatarURL'))[0] as Any | undefined
	} catch (error) {
		noteError('find avatar links', error)
	}
	if (icons) {
		undos.push(
			wrap(
				icons,
				'getUserAvatarURL',
				original =>
					function (this: Any, user: Any, ...rest: unknown[]) {
						const profile = profileNow()
						const id = user?.id ?? user?.userId
						if (profile?.avatar && isMe(id)) return profile.avatar
						return original.call(this, user, ...rest)
					},
				'avatar links',
			),
		)
	} else {
		log('avatar links: not found, avatars come from UserStore only')
	}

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

/**
 * Fills the badge library from profiles the client already holds, so the chips
 * carry real badge pictures the first time the screen is opened instead of
 * waiting for him to browse. His own profile is read first.
 */
export function seedBadgeLibrary(limit = 40): void {
	try {
		const store = (Stores as Any)?.UserProfileStore
		const users = (Stores as Any)?.UserStore
		if (!store?.getUserProfile) return
		const ids: string[] = []
		const mine = myId()
		if (mine) ids.push(mine)
		try {
			const all = users?.getUsers?.()
			if (all && typeof all === 'object') {
				for (const id of Object.keys(all)) {
					if (ids.length >= limit) break
					if (!ids.includes(id)) ids.push(id)
				}
			}
		} catch {
			// Without a user map, his own profile is still read below.
		}
		for (const id of ids) {
			try {
				collectBadges(store.getUserProfile(id))
			} catch {
				// One profile that will not load does not stop the rest.
			}
		}
		log(`badges: library seeded from ${ids.length} profiles`)
	} catch (error) {
		noteError('seed badges', error)
	}
}

/** Makes Discord draw the signed-in user again after a save. */
export function redraw(): void {
	for (const name of ['UserStore', 'UserProfileStore']) {
		try {
			const store = (Stores as Any)?.[name]
			store?.emitChange?.()
		} catch (error) {
			noteError(`redraw ${name}`, error)
		}
	}
}
