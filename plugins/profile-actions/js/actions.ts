/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { FileModule } from '@valenced/discord/native'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { Share } from 'react-native'
import { copy, log, noteError, toast } from './log'

type Any = Record<string, any>

const CDN = 'https://cdn.discordapp.com'

/** The filter builder's typings only know Discord's known prop sets. */
const anyProps = withProps as unknown as (props: string, ...rest: string[]) => any

const store = <T>(name: string): T | undefined => {
	try {
		return (Stores as unknown as Record<string, T>)[name]
	} catch {
		return undefined
	}
}

export function userById(userId: string): Any | undefined {
	const users = store<{ getUser?: (id: string) => Any }>('UserStore')
	try {
		return users?.getUser?.(userId)
	} catch {
		return undefined
	}
}

function profileOf(userId: string): Any | undefined {
	const profiles = store<{ getUserProfile?: (id: string) => Any }>(
		'UserProfileStore',
	)
	try {
		return profiles?.getUserProfile?.(userId)
	} catch {
		return undefined
	}
}

/** Animated avatars and banners are gifs. */
const extOf = (hash: string): string => (hash.startsWith('a_') ? 'gif' : 'png')

export function avatarUrl(userId: string, user: Any): string | undefined {
	const hash = typeof user?.avatar === 'string' ? user.avatar : null
	if (hash) {
		return `${CDN}/avatars/${userId}/${hash}.${extOf(hash)}?size=1024`
	}
	// No picture of his own: Discord's default avatar for that account.
	try {
		const index = Number((BigInt(userId) >> 22n) % 6n)
		return `${CDN}/embed/avatars/${index}.png`
	} catch {
		return undefined
	}
}

export function bannerUrl(userId: string, hash: string): string | undefined {
	return hash ? `${CDN}/banners/${userId}/${hash}.${extOf(hash)}?size=1024` : undefined
}

/** Discord keeps colours as plain numbers. */
export function hexColor(value: unknown): string | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
	const n = Math.max(0, Math.min(0xffffff, Math.trunc(value)))
	return `#${n.toString(16).padStart(6, '0').toUpperCase()}`
}

function numbers(value: unknown): number[] {
	return Array.isArray(value)
		? value.filter((item): item is number => typeof item === 'number')
		: []
}

export interface Facts {
	/** The banner picture's hash, when there is one. */
	banner: string | null
	/** Discord's older single accent colour. */
	accent: number | null
	/** The two profile theme colours, primary first. */
	themeColors: number[]
}

interface Http {
	get(options: Any): Promise<{ body?: Any }>
}

let cachedHttp: Http | undefined
function http(): Http | undefined {
	if (cachedHttp) return cachedHttp
	try {
		const found = lookupModule(withProps('HTTP', 'patch'))[0] as
			| { HTTP?: Http }
			| undefined
		cachedHttp = found?.HTTP
	} catch {
		cachedHttp = undefined
	}
	return cachedHttp
}

interface Constants {
	Endpoints?: { USER_PROFILE?: (userId: string) => string }
}

let cachedConstants: Constants | undefined
function constants(): Constants | undefined {
	if (cachedConstants) return cachedConstants
	try {
		getModules(
			anyProps('Endpoints', 'ME') as never,
			(module: Any) => {
				if (cachedConstants) return
				if (typeof module?.Endpoints?.USER_PROFILE === 'function') {
					cachedConstants = module
				}
			},
			{ max: 5 },
		)
	} catch {
		cachedConstants = undefined
	}
	return cachedConstants
}

/** Discord's own profile endpoint, for the parts the store has not loaded. */
async function fetchProfile(userId: string): Promise<Partial<Facts>> {
	const client = http()
	const endpoints = constants()
	if (!client?.get || !endpoints?.Endpoints?.USER_PROFILE) return {}
	try {
		const { body } = await client.get({
			url: endpoints.Endpoints.USER_PROFILE(userId),
			query: { with_mutual_guilds: false, with_mutual_friends: false },
		})
		const profile = body?.user_profile ?? {}
		return {
			banner: typeof profile.banner === 'string' ? profile.banner : null,
			accent:
				typeof profile.accent_color === 'number' ? profile.accent_color : null,
			themeColors: numbers(profile.theme_colors),
		}
	} catch (error) {
		noteError('profile request', error)
		return {}
	}
}

/** What the app already holds for this profile, with no waiting. */
export function factsNow(userId: string): Facts {
	const profile = profileOf(userId)
	const raw = profile?._userProfile
	return {
		banner: profile?.banner ?? raw?.banner ?? userById(userId)?.banner ?? null,
		accent:
			typeof profile?.accentColor === 'number'
				? profile.accentColor
				: typeof raw?.accent_color === 'number'
					? raw.accent_color
					: null,
		themeColors: numbers(profile?.themeColors ?? raw?.theme_colors),
	}
}

/** What the profile holds, topped up from Discord's endpoint when it is thin. */
export async function factsFor(userId: string): Promise<Facts> {
	const facts: Facts = factsNow(userId)

	if (!facts.banner || facts.themeColors.length === 0) {
		const fetched = await fetchProfile(userId)
		facts.banner ??= fetched.banner ?? null
		if (facts.accent == null && typeof fetched.accent === 'number') {
			facts.accent = fetched.accent
		}
		if (facts.themeColors.length === 0 && fetched.themeColors?.length) {
			facts.themeColors = fetched.themeColors
		}
	}

	return facts
}

/** The picture or banner as bytes, in base64. */
async function download(url: string): Promise<string | undefined> {
	const response = await fetch(url)
	if (!response.ok) return undefined
	const type = response.headers?.get?.('content-type') ?? ''
	if (type && !/^image\//.test(type)) return undefined
	const blob = await response.blob()
	const data: string = await new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result ?? ''))
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(blob)
	})
	const at = data.indexOf('base64,')
	return at >= 0 ? data.slice(at + 7) : undefined
}

/** Discord's own media download, for builds without the gallery method. */
async function viaDiscordMedia(url: string): Promise<boolean> {
	try {
		const found = lookupModule(withProps('downloadMediaAsset'))[0] as
			| { downloadMediaAsset?: (url: string, type?: number) => Promise<unknown> }
			| undefined
		if (typeof found?.downloadMediaAsset !== 'function') return false
		await found.downloadMediaAsset(url, /\.gif(\?|$)/i.test(url) ? 1 : 0)
		log('handed the image to Discord\'s own media download')
		return true
	} catch (error) {
		noteError('media download', error)
		return false
	}
}

export type SaveRoute = 'gallery' | 'discord' | 'share' | 'copied'

/**
 * Puts the image where he can keep it: the phone's gallery when the app can
 * write there, the share sheet when it cannot, and the link when all else fails.
 */
export async function saveImage(
	url: string | undefined,
	name: string,
): Promise<SaveRoute> {
	if (!url) {
		toast('There is nothing to save here')
		return 'copied'
	}

	const gif = /\.gif(\?|$)/i.test(url)
	const file = `${name}.${gif ? 'gif' : 'png'}`

	try {
		const base64 = await download(url)
		if (base64) {
			const path: string = await (FileModule as Any).writeFile(
				'cache',
				`profile-actions/${file}`,
				base64,
				'base64',
			)
			const uri = String(path).startsWith('file://')
				? String(path)
				: `file://${path}`

			const gallery = (FileModule as Any).saveFileToGallery
			if (!gif && typeof gallery === 'function') {
				try {
					await gallery(uri, file, 'PNG')
					log(`${file} saved to the gallery`)
					return 'gallery'
				} catch (error) {
					noteError('gallery', error)
				}
			}
			if (await viaDiscordMedia(url)) return 'discord'

			try {
				await Share.share({ url: uri, message: url })
				log(`${file} handed to the share sheet`)
				return 'share'
			} catch (error) {
				noteError('share', error)
			}
		}
	} catch (error) {
		noteError('download', error)
	}

	copy(url, 'Could not save it — the link is copied')
	return 'copied'
}
