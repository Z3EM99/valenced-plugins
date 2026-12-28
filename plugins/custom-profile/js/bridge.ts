/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor screen keeps its profile in its own shape, per account. The
 * drawing side keeps one profile in the shape it draws from. This file is the
 * join: the screen's record lives in the same document as everything else, and
 * every save is copied across into the profile that is drawn, so a save shows
 * on the account straight away.
 */
import { Stores } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'
import type { CustomProfileData } from './ported/data'
import { redraw } from './render'
import { hasAnything, saveProfile, settings, type PortedSaved, type Profile } from './store'

let storage: JsonStorage<any> | null = null

const EMPTY: Required<PortedSaved> = { accounts: {}, enabled: {}, presets: {}, layouts: {} }

/** The signed-in account, the only one this build draws over. */
export function signedInId(): string | undefined {
	try {
		const id = (Stores as any)?.AuthenticationStore?.getId?.()
		return typeof id === 'string' && id ? id : undefined
	} catch {
		return undefined
	}
}

export function readPorted(): Required<PortedSaved> {
	const saved = (storage?.cache as any)?.ported as PortedSaved | undefined
	return {
		accounts: { ...(saved?.accounts ?? {}) },
		enabled: { ...(saved?.enabled ?? {}) },
		presets: { ...(saved?.presets ?? {}) },
		layouts: { ...(saved?.layouts ?? {}) },
	}
}

export function writeSection(section: string, value: unknown): void {
	const next = { ...readPorted(), [section]: value }
	try {
		void storage?.set?.({ ported: next } as any)
	} catch {
		// A profile that cannot be stored still applies until the app closes.
	}
	if (section === 'accounts' || section === 'enabled') projectToProfile()
}

/** Copies the signed-in account's saved profile into the shape the drawing code reads. */
export function projectToProfile(): void {
	const id = signedInId()
	if (!id) return
	const ported = readPorted()
	const data = ported.accounts[id]
	const next = data && ported.enabled[id] ? dataToProfile(data) : {}
	const current = settings().profile
	if (JSON.stringify(current) === JSON.stringify(next)) return
	saveProfile(next)
	redraw()
}

function put<T extends object>(target: T, key: string, value: unknown): void {
	if (value === undefined || value === null || value === '') return
	if (Array.isArray(value) && value.length === 0) return
	if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0) return
	;(target as any)[key] = value
}

/** The screen's profile, as the shape that is drawn. */
export function dataToProfile(data: CustomProfileData): Profile {
	const profile: Profile = {}
	put(profile, 'username', data.username)
	put(profile, 'globalName', data.globalName)
	put(profile, 'avatar', data.avatar)
	put(profile, 'banner', data.banner)
	put(profile, 'bio', data.bio)
	put(profile, 'pronouns', data.pronouns)
	put(profile, 'createdAt', data.createdAt)
	put(profile, 'color1', data.accentColor)
	put(profile, 'color2', data.accentColor2)
	put(profile, 'email', data.email)
	put(profile, 'phone', data.phone)
	put(profile, 'nitro', data.nitro)
	put(profile, 'nitroSince', data.nitroSince)

	const badges: Record<string, unknown> = {}
	put(badges, 'flags', data.badgeFlags)
	put(badges, 'nitroLevel', data.nitroLevel)
	put(badges, 'oldName', data.oldName)
	put(badges, 'boostMonths', data.boostMonths)
	put(badges, 'customIds', data.customBadgeIds)
	put(badges, 'tiered', data.tieredBadges)
	if (Object.keys(badges).length > 0) profile.badges = badges as Profile['badges']

	const cosmetics: Record<string, unknown> = {}
	put(cosmetics, 'decoration', data.decorationAsset)
	put(cosmetics, 'effect', data.profileEffectId)
	put(cosmetics, 'frame', data.profileFrameId)
	put(cosmetics, 'nameplateSku', data.nameplate?.skuId)
	put(cosmetics, 'nameplateAsset', data.nameplate?.asset)
	put(cosmetics, 'nameplateLabel', data.nameplate?.label)
	put(cosmetics, 'nameplatePalette', data.nameplate?.palette)
	put(cosmetics, 'nameFont', data.displayNameStyles?.fontId)
	put(cosmetics, 'nameEffect', data.displayNameStyles?.effectId)
	put(cosmetics, 'nameColors', data.displayNameStyles?.colors)
	if (Object.keys(cosmetics).length > 0) profile.cosmetics = cosmetics as Profile['cosmetics']

	return profile
}

/** The drawn profile, back in the shape the screen edits. */
export function profileToData(profile: Profile): CustomProfileData {
	const badges = profile.badges ?? {}
	const cosmetics = profile.cosmetics ?? {}
	const data: CustomProfileData = {}
	const copy = (key: keyof CustomProfileData, value: unknown) => {
		if (value === undefined || value === null || value === '') return
		;(data as any)[key] = value
	}
	copy('username', profile.username)
	copy('globalName', profile.globalName)
	copy('avatar', profile.avatar)
	copy('banner', profile.banner)
	copy('bio', profile.bio)
	copy('pronouns', profile.pronouns)
	copy('createdAt', profile.createdAt)
	copy('accentColor', profile.color1)
	copy('accentColor2', profile.color2)
	copy('email', profile.email)
	copy('phone', profile.phone)
	copy('nitro', profile.nitro)
	copy('nitroSince', profile.nitroSince)
	copy('badgeFlags', badges.flags)
	copy('nitroLevel', badges.nitroLevel)
	copy('oldName', badges.oldName)
	copy('boostMonths', badges.boostMonths)
	copy('customBadgeIds', badges.customIds)
	copy('tieredBadges', badges.tiered)
	copy('decorationAsset', cosmetics.decoration)
	copy('profileEffectId', cosmetics.effect)
	copy('profileFrameId', cosmetics.frame)
	if (cosmetics.nameplateSku) {
		data.nameplate = {
			skuId: cosmetics.nameplateSku,
			asset: cosmetics.nameplateAsset ?? '',
			label: cosmetics.nameplateLabel,
			palette: cosmetics.nameplatePalette,
		}
	}
	if (typeof cosmetics.nameFont === 'number' || typeof cosmetics.nameEffect === 'number') {
		data.displayNameStyles = {
			fontId: cosmetics.nameFont ?? 0,
			effectId: cosmetics.nameEffect ?? 0,
			colors: cosmetics.nameColors ?? [],
		}
	}
	return data
}

/** Called once the document is loaded: keeps an older saved profile, and shows the current one. */
export function bindPorted(next: JsonStorage<any> | null): void {
	storage = next
	if (!next) return
	try {
		const id = signedInId()
		const ported = readPorted()
		const current = settings().profile
		// A profile saved before this editor existed is still the user's profile.
		if (id && !ported.accounts[id] && hasAnything(current)) {
			writeSection('accounts', { ...ported.accounts, [id]: profileToData(current) })
			writeSection('enabled', { ...ported.enabled, [id]: true })
		}
		projectToProfile()
	} catch {
		// Nothing saved yet is not a failure.
	}
}
