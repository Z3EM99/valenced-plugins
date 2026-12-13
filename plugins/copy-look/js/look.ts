/**
 * Reads the look of one profile, and the guild behind its server tag.
 *
 * Everything here is read-only. Discord keeps the parts of a profile in three
 * places, so a look is assembled from all of them and then topped up from
 * Discord's own profile endpoint:
 *   - the user object: avatar, avatar decoration, nameplate, primary guild
 *   - the profile (UserProfileStore): banner, accent colour, theme colours,
 *     profile effect and profile frame
 *   - the guild store: the server name, when he is a member of it
 */

import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

type Any = Record<string, any>

const CDN = 'https://cdn.discordapp.com'

/** Discord's CollectiblesItemType. */
export const DECORATION_TYPE = 0
export const EFFECT_TYPE = 1
export const NAMEPLATE_TYPE = 2
export const FRAME_TYPE = 3

export interface Collectible {
	skuId?: string
	sku_id?: string
	type?: number
}

export interface GuildRef {
	guildId: string
	tag: string | null
	badge: string | null
}

export interface Look {
	userId: string
	username: string
	displayName: string
	avatarHash: string | null
	bannerHash: string | null
	accentColor: number | null
	themeColors: number[] | null
	decorationSkuId: string | null
	effectSkuId: string | null
	nameplateSkuId: string | null
	frameSkuId: string | null
	guild: GuildRef | null
	bio: string
	pronouns: string
	nameStyles: Any | null
	status: CustomStatus | null
}

export interface CustomStatus {
	text: string
	emojiName: string | null
	emojiId: string | null
}

export type GuildState =
	| { state: 'member'; name: string | null; guildId: string }
	| { state: 'invite'; name: string | null; guildId: string; inviteUrl: string }
	| { state: 'public'; name: string | null; guildId: string }
	| { state: 'private'; name: null; guildId: string }

export interface Http {
	get(options: Any): Promise<{ body?: Any }>
	patch(options: Any): Promise<{ body?: Any }>
}

export interface AccountRequest {
	saveProfileAndAccountRequest?: (body: Any, headers?: Any) => Promise<unknown>
}

/**
 * Discord's own account save, the one its Save button uses. It is called with
 * the body only, so the URL and the method are Discord's own and never guessed
 * here - a relative or hand-built url is exactly what the API rejects.
 */
let cachedAccount: AccountRequest | undefined
export function accountRequest(): AccountRequest | undefined {
	if (cachedAccount) return cachedAccount
	try {
		getModules(
			withProps<AccountRequest>('saveProfileAndAccountRequest'),
			module => {
				if (cachedAccount) return
				if (typeof module?.saveProfileAndAccountRequest === 'function') {
					cachedAccount = module
				}
			},
			{ max: 5 },
		)
	} catch {
		cachedAccount = undefined
	}
	return cachedAccount
}

export interface Constants {
	ME?: string
	Endpoints?: { USER_PROFILE?: (userId: string) => string }
}

function store<T>(name: string): T | undefined {
	try {
		return (Stores as unknown as Record<string, T>)[name]
	} catch {
		return undefined
	}
}

let cachedHttp: Http | undefined
export function http(): Http | undefined {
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

let cachedConstants: Constants | undefined
export function constants(): Constants | undefined {
	if (cachedConstants) return cachedConstants
	try {
		getModules(
			withProps<Constants>('Endpoints', 'ME'),
			module => {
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

export function currentUser(): Any | undefined {
	const users = store<{ getCurrentUser?: () => Any }>('UserStore')
	try {
		return users?.getCurrentUser?.()
	} catch {
		return undefined
	}
}

export function currentUserId(): string | undefined {
	const id = currentUser()?.id
	return typeof id === 'string' ? id : undefined
}

export function knownUsers(): Any[] {
	const users = store<{ getUsers?: () => Record<string, Any> }>('UserStore')
	try {
		const all = users?.getUsers?.()
		return all ? Object.values(all) : []
	} catch {
		return []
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

export function avatarUrl(
	userId: string,
	hash: string | null | undefined,
	size = 128,
	force?: 'png' | 'gif',
): string | undefined {
	if (!hash) return undefined
	const ext = force ?? (hash.startsWith('a_') ? 'gif' : 'png')
	return `${CDN}/avatars/${userId}/${hash}.${ext}?size=${size}`
}

export function bannerUrl(
	userId: string,
	hash: string | null | undefined,
	size = 600,
	force?: 'png' | 'gif',
): string | undefined {
	if (!hash) return undefined
	const ext = force ?? (hash.startsWith('a_') ? 'gif' : 'png')
	return `${CDN}/banners/${userId}/${hash}.${ext}?size=${size}`
}

function skuOf(item: Collectible | undefined | null): string | null {
	if (!item) return null
	const sku = item.skuId ?? item.sku_id
	return typeof sku === 'string' ? sku : null
}

function collectiblesOf(profile: Any | undefined): Collectible[] {
	if (!profile) return []
	const list = profile.collectibles ?? profile._userProfile?.collectibles
	return Array.isArray(list) ? (list as Collectible[]) : []
}

function byType(list: Collectible[], type: number): Collectible | undefined {
	return list.find(item => item?.type === type)
}

function primaryGuildOf(user: Any): GuildRef | null {
	const primary = user?.primaryGuild ?? user?.primary_guild
	if (!primary) return null
	const guildId = primary.identityGuildId ?? primary.identity_guild_id
	if (typeof guildId !== 'string' || guildId.length === 0) return null
	const tag = primary.tag ?? null
	const badge = primary.badge ?? null
	return { guildId, tag, badge }
}

/** Assembles a look from what the app already holds. */
export function readLook(userId: string): Look | null {
	const user = userById(userId)
	if (!user) return null

	const profile = profileOf(userId)
	const raw = profile?._userProfile
	const collectibles = collectiblesOf(profile)

	const decoration = user.avatarDecoration ?? user.avatar_decoration_data
	const nameplate = user.collectibles?.nameplate

	return {
		userId,
		username: typeof user.username === 'string' ? user.username : '',
		displayName:
			user.globalName ??
			user.global_name ??
			(typeof user.username === 'string' ? user.username : ''),
		avatarHash: user.avatar ?? null,
		bannerHash: profile?.banner ?? raw?.banner ?? user.banner ?? null,
		accentColor: profile?.accentColor ?? raw?.accent_color ?? null,
		themeColors: profile?.themeColors ?? raw?.theme_colors ?? null,
		decorationSkuId: skuOf(decoration),
		effectSkuId: skuOf(profile?.profileEffect ?? byType(collectibles, EFFECT_TYPE)),
		nameplateSkuId: skuOf(nameplate ?? byType(collectibles, NAMEPLATE_TYPE)),
		frameSkuId: skuOf(profile?.profileFrame ?? byType(collectibles, FRAME_TYPE)),
		guild: primaryGuildOf(user),
		bio: typeof profile?.bio === 'string' ? profile.bio : '',
		pronouns: typeof profile?.pronouns === 'string' ? profile.pronouns : '',
		nameStyles: user.displayNameStyles ?? user.display_name_styles ?? null,
		status: customStatus(userId),
	}
}

function numberOrNull(value: unknown): number | null {
	return typeof value === 'number' ? value : null
}

function themeColorsOrNull(value: unknown): number[] | null {
	if (!Array.isArray(value)) return null
	const colors = value.filter((item): item is number => typeof item === 'number')
	return colors.length > 0 ? colors : null
}

/** Fills in the profile-only parts from Discord's own profile endpoint. */
export async function fetchLook(userId: string): Promise<Partial<Look> | null> {
	const client = http()
	const endpoints = constants()
	if (!client?.get || !endpoints?.Endpoints?.USER_PROFILE) return null

	const { body } = await client.get({
		url: endpoints.Endpoints.USER_PROFILE(userId),
		query: { with_mutual_guilds: false, with_mutual_friends: false },
	})

	const user = body?.user ?? {}
	const profile = body?.user_profile ?? {}
	const collectibles = Array.isArray(profile.collectibles)
		? (profile.collectibles as Collectible[])
		: []
	const decoration = user.avatar_decoration_data ?? null
	const nameplate = user.collectibles?.nameplate ?? null
	const primary = user.primary_guild ?? user.primaryGuild ?? null

	const guildId = primary?.identity_guild_id ?? primary?.identityGuildId
	const patch: Partial<Look> = {
		username: typeof user.username === 'string' ? user.username : undefined,
		displayName:
			user.global_name ??
			user.globalName ??
			(typeof user.username === 'string' ? user.username : undefined),
		avatarHash: user.avatar ?? undefined,
		bannerHash: profile.banner ?? undefined,
		accentColor: numberOrNull(profile.accent_color),
		themeColors: themeColorsOrNull(profile.theme_colors),
		decorationSkuId: skuOf(decoration),
		effectSkuId: skuOf(byType(collectibles, EFFECT_TYPE)),
		nameplateSkuId: skuOf(nameplate ?? byType(collectibles, NAMEPLATE_TYPE)),
		frameSkuId: skuOf(byType(collectibles, FRAME_TYPE)),
		guild:
			typeof guildId === 'string' && guildId.length > 0
				? { guildId, tag: primary.tag ?? null, badge: primary.badge ?? null }
				: null,
		bio: typeof profile.bio === 'string' ? profile.bio : '',
		pronouns: typeof profile.pronouns === 'string' ? profile.pronouns : '',
		nameStyles: user.display_name_styles ?? user.displayNameStyles ?? null,
	}

	return patch
}

/** Store first (instant), then the endpoint for anything it does not hold. */
export async function loadLook(userId: string): Promise<Look> {
	const base: Look = readLook(userId) ?? {
		userId,
		username: '',
		displayName: '',
		avatarHash: null,
		bannerHash: null,
		accentColor: null,
		themeColors: null,
		decorationSkuId: null,
		effectSkuId: null,
		nameplateSkuId: null,
		frameSkuId: null,
		guild: null,
		bio: '',
		pronouns: '',
		nameStyles: null,
		status: null,
	}

	try {
		const fetched = await fetchLook(userId)
		if (fetched) {
			for (const key of Object.keys(fetched) as (keyof Look)[]) {
				const value = fetched[key]
				if (value !== undefined && value !== null) {
					;(base as Any)[key] = value
				}
			}
		}
	} catch {
		// The store copy is what we have; the sheet says what is missing.
	}

	return base
}

/** His own collectibles, so a new effect or frame never drops the others. */
export function ownCollectibles(): Collectible[] {
	const id = currentUserId()
	if (!id) return []
	return collectiblesOf(profileOf(id))
}

/** The banner hash Discord holds for a user right now, for a read-back check. */
export async function profileBannerHash(
	userId: string,
): Promise<string | null | undefined> {
	const client = http()
	const endpoints = constants()
	if (!client?.get || !endpoints?.Endpoints?.USER_PROFILE) return undefined
	try {
		const { body } = await client.get({
			url: endpoints.Endpoints.USER_PROFILE(userId),
		})
		const banner = body?.user_profile?.banner
		return typeof banner === 'string' ? banner : null
	} catch {
		return undefined
	}
}

/** The custom status of one user, as the presence store holds it. */
export function customStatus(userId: string): CustomStatus | null {
	try {
		const presence = store<{
			getCustomStatus?: (id: string) => Any
			getUserStatus?: (id: string) => Any
		}>('PresenceStore')
		const raw = presence?.getCustomStatus?.(userId)
		if (!raw || typeof raw !== 'object') return null
		const text = typeof raw.text === 'string' ? raw.text : ''
		const emojiName =
			raw.emojiName ?? raw.emoji_name ?? raw.emoji?.name ?? null
		const emojiId = raw.emojiId ?? raw.emoji_id ?? raw.emoji?.id ?? null
		if (!text && !emojiName && !emojiId) return null
		return {
			text,
			emojiName: typeof emojiName === 'string' ? emojiName : null,
			emojiId: typeof emojiId === 'string' ? emojiId : null,
		}
	} catch {
		return null
	}
}

/** Whether he is already in a guild, which is what a server tag needs. */
export function isMember(guildId: string): boolean {
	try {
		const guilds = store<{ getGuild?: (id: string) => Any }>('GuildStore')
		return Boolean(guilds?.getGuild?.(guildId))
	} catch {
		return false
	}
}

/**
 * The server behind a server tag. A plugin cannot mint an invite, so this asks
 * Discord what it will answer: the guild itself when he is a member, then the
 * public preview and widget for a server he is not in.
 */
export async function resolveGuild(guildId: string): Promise<GuildState> {
	const guilds = store<{ getGuild?: (id: string) => Any }>('GuildStore')
	try {
		const guild = guilds?.getGuild?.(guildId)
		if (guild) {
			return {
				state: 'member',
				guildId,
				name: typeof guild.name === 'string' ? guild.name : null,
			}
		}
	} catch {
		// Fall through to the public endpoints.
	}

	const client = http()
	if (!client?.get) return { state: 'private', guildId, name: null }

	let name: string | null = null
	let inviteUrl: string | null = null
	let known = false

	try {
		const { body } = await client.get({ url: `/guilds/${guildId}/preview` })
		if (body && typeof body.name === 'string') {
			name = body.name
			known = true
		}
	} catch {
		// Not previewable.
	}

	try {
		const { body } = await client.get({ url: `/guilds/${guildId}/widget.json` })
		const invite = body?.instant_invite
		if (typeof invite === 'string' && invite.length > 0) {
			inviteUrl = invite
			known = true
		}
	} catch {
		// No public widget.
	}

	if (inviteUrl) return { state: 'invite', guildId, name, inviteUrl }
	if (known) return { state: 'public', guildId, name }
	return { state: 'private', guildId, name: null }
}
