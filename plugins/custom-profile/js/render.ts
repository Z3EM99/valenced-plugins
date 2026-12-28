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
import { probeBadges } from './badgeprobe'
import { BADGES, BOOST_ICONS, GIFT_IDS, NITRO_LEVELS, SPECIAL_BADGES, TIERED_BADGES } from './ported/data'
import {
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
 * The badges as Discord's own list of them. Every one has to arrive with the picture Discord draws it with: a badge
 * with no picture is not skipped on screen, it is drawn as an empty slot, which reads as a transparent gap. So the
 * picture is attached here, from Discord's own badge catalogue that this plugin already carries, and a badge with no
 * picture at all is left out rather than sent empty.
 */
function badgeEntry(id: string, description: string, picture: string | undefined): Any | undefined {
	if (!picture || !picture.startsWith('https://')) return undefined
	// Both fields, because builds differ over which one they read for a badge's picture
	return { id, description, simple_icon_url: picture, simple_icon_raster_url: picture }
}

function badgeList(profile: Profile): Any[] | undefined {
	const badges = profile.badges
	if (!badges) return undefined
	const list: Any[] = []
	const add = (entry: Any | undefined) => {
		if (entry) list.push(entry)
	}

	// Picked from the library of pictures taken off real profiles
	for (const badge of badges.chosen ?? []) {
		if (typeof badge?.url !== 'string') continue
		add(badgeEntry(badge.id, badge.description ?? badge.id, badge.url))
	}

	// The flag badges, whose pictures are Discord's own
	if (typeof badges.flags === 'number' && badges.flags > 0) {
		for (const flag of BADGES) {
			if (!(badges.flags & flag.flag)) continue
			const id = flag.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
			add(badgeEntry(id, flag.label, flag.icon))
		}
	}

	if (typeof badges.nitroLevel === 'number' && badges.nitroLevel >= 0) {
		const art = NITRO_LEVELS[badges.nitroLevel]?.icon
		add(badgeEntry('premium', `Nitro ${badges.nitroLevel}`, art))
	}
	if (badges.oldName) {
		add(badgeEntry('legacy_username', `Originally known as ${badges.oldName}`, SPECIAL_BADGES.oldname?.icon))
	}
	if (typeof badges.giftTier === 'number' && badges.giftTier >= 0) {
		const giftId = GIFT_IDS[badges.giftTier]
		add(badgeEntry('gifting', `Gift tier ${badges.giftTier}`, giftId ? SPECIAL_BADGES[giftId]?.icon : undefined))
	}
	if (typeof badges.boostMonths === 'number' && badges.boostMonths >= 0) {
		add(badgeEntry('premium_guild_since', `Boosting for ${badges.boostMonths} months`, BOOST_ICONS[badges.boostMonths]))
	}

	for (const id of badges.customIds ?? []) {
		if (typeof id !== 'string' || !id) continue
		add(badgeEntry(id, SPECIAL_BADGES[id]?.label ?? id, SPECIAL_BADGES[id]?.icon ?? settings().badgeArt?.[id]?.url))
	}

	for (const [key, tier] of Object.entries(badges.tiered ?? {})) {
		const entry = TIERED_BADGES.find(badge => badge.key === key)
		const art = entry?.tiers[tier]?.icon
		add(badgeEntry(key, entry?.tiers[tier]?.label ?? `${key} ${tier}`, art))
	}

	return list.length ? list : undefined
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
function isMe(id: unknown): boolean {
	const mine = myId()
	return typeof id === 'string' && !!mine && id === mine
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
	const { lookInEdit, lookInAccount } = settings()
	const screen = askingScreen()
	if (saidScreen !== screen) {
		saidScreen = screen
		log(`edit look: the screen asking is ${screen}`)
	}
	if (screen === 'account') return lookInAccount === true
	// The profile screen, or a caller the stack cannot name: the profile switch decides, and the account screen is
	// never faked without being named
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
		undos.push(
			wrap(
				users,
				'getCurrentUser',
				original =>
					function (this: Any, ...rest: unknown[]) {
						const user = original.call(this, ...rest)
						if (user) realUser = user
						try {
							if (!wantCustomHere()) return user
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

	// Read-only: what the badge directory holds for the Orbs line, once per run
	try {
		probeBadges()
	} catch (error) {
		noteError('badge probe', error)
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
