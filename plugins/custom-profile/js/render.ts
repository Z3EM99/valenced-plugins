/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * How the saved profile reaches the screen: the three places Discord asks for
 * a user, a profile, or an avatar link are wrapped, and only the signed-in
 * account is answered with the custom profile. Everything else is passed
 * through untouched.
 *
 * Each wrapper is installed by hand rather than through a patcher, so that a
 * module Discord has renamed is a logged miss and not a broken plugin: the
 * original function stays in place and the app behaves as if the plugin were
 * off.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { dataVersion, hasAnything, myId, settings, type Profile } from './store'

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
		const patched = build(original)
		module[key] = patched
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

/** The user Discord is asked for: the name and avatar come from the profile. */
function fakeUser(user: Any, profile: Profile): Any {
	if (!user || typeof user !== 'object') return user
	const cached = userCache.get(user)
	if (cached && cached.version === dataVersion()) return cached.fake
	const overrides: Any = {}
	if (profile.username) overrides.username = profile.username
	if (profile.globalName) {
		overrides.globalName = profile.globalName
		overrides.displayName = profile.globalName
	}
	if (profile.avatar) overrides.avatar = profile.avatar
	const fake = withOverrides(user, overrides)
	userCache.set(user, { version: dataVersion(), fake })
	return fake
}

/** The profile Discord is asked for: bio, pronouns, colours and banner. */
function fakeProfile(profile: Any, mine: Profile): Any {
	if (!profile || typeof profile !== 'object') return profile
	const cached = profileCache.get(profile)
	if (cached && cached.version === dataVersion()) return cached.fake
	const overrides: Any = {}
	if (mine.bio !== undefined) overrides.bio = mine.bio
	if (mine.pronouns !== undefined) overrides.pronouns = mine.pronouns
	if (typeof mine.color1 === 'number') overrides.accentColor = mine.color1
	if (typeof mine.color1 === 'number' || typeof mine.color2 === 'number') {
		const colors = [mine.color1, mine.color2].filter((value): value is number => typeof value === 'number')
		overrides.themeColors = colors
		overrides.theme_colors = colors
	}
	if (mine.banner) overrides.banner = mine.banner
	const fake = withOverrides(profile, overrides)
	profileCache.set(profile, { version: dataVersion(), fake })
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
