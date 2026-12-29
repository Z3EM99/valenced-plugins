/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor screen keeps its profile in its own shape, per account. The
 * drawing side keeps one profile in the shape it draws from. This file is the
 * join: the screen's record lives in the same document as everything else, and
 * every save is copied across into the profile that is drawn.
 *
 * Nothing here runs while the app is starting. The reference to the storage
 * document is kept, and the rest happens the first time a screen is opened.
 */
import { Stores } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'
import type { CustomProfileData } from './ported/data'
import { syncFromStorage } from './ported/store'
import { log, noteError } from './log'
import { redraw } from './render'
import { hasAnything, saveProfile, settings, type PortedSaved, type Profile } from './store'

let storage: JsonStorage<any> | null = null
let started = false

const describeValue = (value: unknown): string => {
	if (Array.isArray(value)) return `array(${value.length})`
	if (value === undefined) return 'nothing'
	if (value === null) return 'null'
	if (typeof value === 'object') return `object(${Object.keys(value as Any).join('/')})`
	return `${typeof value}:${String(value)}`
}

const EMPTY: Required<PortedSaved> = { accounts: {}, enabled: {}, presets: {}, layouts: {} }

/** Keeps the document for later. Reading it waits until a screen is opened. */
export function bindPorted(next: JsonStorage<any> | null): void {
	// A document that has not been read yet is read here: a second handle on the same file (a reload makes one) starts
	// with no cache, and every read through it answered with an empty record until something loaded it
	try {
		if (next && next.loaded !== true && !(next as any).cache) {
			Promise.resolve((next as any).get?.())
				.then(() => {
					try {
						syncFromStorage()
						projectToProfile()
						log('storage: the document was read after binding, the look is drawn from it')
					} catch (error) {
						noteError('storage: after load', error)
					}
				})
				.catch(() => undefined)
		}
	} catch {
		// A document that cannot be read is not a failure to start.
	}
	storage = next
}

/** Lets go of one document, and only if it is still the one bound: a reload hands over a new one first. */
export function unbindPorted(which: JsonStorage<any> | null): void {
	if (storage === which) storage = null
}

/**
 * The signed-in account, the only one this build draws over. Discord does not always hand out the same id for it: the
 * auth store and the user record can each carry a different one on a build like this, so an id that already has a
 * saved record wins — that is the account this document belongs to.
 */
export function signedInId(): string | undefined {
	const candidates: string[] = []
	try {
		const id = (Stores as any)?.AuthenticationStore?.getId?.()
		if (typeof id === 'string' && id) candidates.push(id)
	} catch {
		// The auth store is not there; the current user still is.
	}
	try {
		const id = (Stores as any)?.UserStore?.getCurrentUser?.()?.id
		if (typeof id === 'string' && id) candidates.push(id)
	} catch {
		// No user store either.
	}
	try {
		const accounts = readPorted().accounts
		for (const id of candidates) {
			if (Object.keys(accounts[id] ?? {}).length) return id
		}
		const saved = Object.keys(accounts).filter(id => Object.keys(accounts[id] ?? {}).length)
		if (saved.length === 1) return saved[0]
	} catch {
		// Nothing saved yet.
	}
	return candidates[0]
}

export function readPorted(): Required<PortedSaved> {
	// The document is the only place a section is read from. Its set() merges into the same cache before the disk write,
	// so a section saved a moment ago is already here; a second copy of the record kept in this module could only ever
	// disagree with it.
	const saved = (storage?.cache as any)?.ported as PortedSaved | undefined
	return {
		accounts: { ...(saved?.accounts ?? EMPTY.accounts) },
		enabled: { ...(saved?.enabled ?? EMPTY.enabled) },
		presets: { ...(saved?.presets ?? EMPTY.presets) },
		layouts: { ...(saved?.layouts ?? EMPTY.layouts) },
	}
}

/**
 * Runs the work once the document has been read, straight away when it already has. A merge or a write worked out
 * before the document is loaded reads an empty record, and a save then replaces what was there instead of adding to it.
 */
export function whenLoaded(run: () => void): void {
	const doc: any = storage
	if (!doc || doc.loaded === true || doc.cache?.ported !== undefined) {
		run()
		return
	}
	try {
		Promise.resolve(doc.get?.())
			.then(() => run())
			.catch(() => run())
	} catch {
		run()
	}
}

/** Asks the bound document to read itself, for a read that arrives before the load has resolved */
export function loadPorted(): void {
	try {
		Promise.resolve((storage as any)?.get?.()).catch(() => undefined)
	} catch {
		// A document that cannot be read answers empty.
	}
}

/** Whether the document this run reads has been read yet. */
export function portedLoaded(): boolean {
	const doc: any = storage
	return !doc || doc.loaded === true || doc.cache?.ported !== undefined
}

/** What the document holds right now, one line, for the save trace */
export function portedState(): string {
	const doc: any = storage
	const cache = doc?.cache
	const accounts = Object.keys(cache?.ported?.accounts ?? {})
	return `loaded=${doc?.loaded === true} document keys=${Object.keys(cache ?? {}).join(',') || 'none'} ported=${cache?.ported ? 'yes' : 'no'} accounts=${accounts.join(',') || 'none'}`
}

/** Writes several sections in one go: one write, one log line, one projection */
export function writeSections(sections: Partial<Required<PortedSaved>>): void {
	whenLoaded(() => writeSectionsNow(sections))
}

function writeSectionsNow(sections: Partial<Required<PortedSaved>>): void {
	if (!storage) {
		// A write with nothing bound used to return as if it had worked
		log(`write: ${Object.keys(sections).join(',')} dropped, no document is bound`)
		return
	}
	const presetsIn = Object.prototype.hasOwnProperty.call(sections, 'presets')
	const next = { ...readPorted(), ...sections }
	if (presetsIn) log(`write: presets -> handing the document ${describeValue((sections as any).presets?.[Object.keys((sections as any).presets ?? {})[0]])}`)
	try {
		// A document that has not finished loading is written to only after it has: a merge into an unloaded document
		// can land on top of nothing and take the saved profile with it. A loaded one is written to right here, because
		// set() merges into the document's own copy before it returns, and the next read must see this write.
		let write: any
		if (portedLoaded()) {
			write = (storage as any)?.set?.({ ported: next })
		} else {
			const loaded = Promise.resolve((storage as any)?.get?.()).catch(() => undefined)
			write = loaded.then(() => (storage as any)?.set?.({ ported: next }))
		}
		Promise.resolve(write)
			.then(() => {
				if (!presetsIn) return
				const cache: any = (storage as any)?.cache
				const key = Object.keys((sections as any).presets ?? {})[0]
				const account = cache?.ported?.accounts?.[key]?.presets
				log(`write: presets -> document holds ${describeValue(cache?.ported?.presets?.[key])}; ported.accounts.${key}.presets = ${describeValue(account)}`)
			})
			.catch(error => {
				if (presetsIn) log(`write: presets -> the document refused the write: ${(error as any)?.message ?? String(error)}`)
				noteError('save: write', error)
			})
	} catch (error) {
		noteError('save: write', error)
		// A profile that cannot be stored still applies until the app closes.
	}
	if (sections.accounts || sections.enabled) {
		// Off this call's stack: the screen that saved redraws right after.
		setTimeout(() => {
			try {
				projectToProfile()
			} catch {
				// The drawing side catches up on the next save.
			}
		}, 0)
	}
}

/** The document's own top level, read and written a key at a time: the shape the working plugin on this client keeps */
export function readFlat(key: string): unknown {
	try {
		return ((storage as any)?.cache ?? {})[key]
	} catch {
		return undefined
	}
}

export function writeFlat(key: string, value: unknown): void {
	const doc: any = storage
	if (!doc) {
		log(`write: ${key} dropped, no document is bound`)
		return
	}
	try {
		// A document that has not been read yet is read first, then the one key is written
		const ready = doc.loaded === true || !!doc.cache ? Promise.resolve() : Promise.resolve(doc.get?.()).catch(() => undefined)
		ready.then(() => doc.set?.({ [key]: value })).catch(error => noteError(`write: ${key}`, error))
	} catch (error) {
		noteError(`write: ${key}`, error)
	}
}

export function writeSection(section: string, value: unknown): void {
	writeSections({ [section]: value } as Partial<Required<PortedSaved>>)
}

/**
 * What the screen needs before it can show anything: an older saved profile
 * carried into its shape, and its own cache filled. Called once, from a timer,
 * the first time a screen is opened. Never from start.
 */
export function startPorted(): void {
	if (started || !storage) return
	started = true
	whenLoaded(startPortedNow)
}

function startPortedNow(): void {
	try {
		const id = signedInId()
		const ported = readPorted()
		// Said once, before anything reads: whether the saved list is in the document at all
		const atStart = id ? (ported.accounts?.[id] as any)?.presets : undefined
		const sectionAtStart = id ? (ported.presets as any)?.[id] : undefined
		log(`start: ported.accounts.${id ?? 'none'}.presets = ${Array.isArray(atStart) ? `array(${atStart.length})` : String(atStart)}; ported.presets = ${Array.isArray(sectionAtStart) ? `array(${sectionAtStart.length})` : String(sectionAtStart)}`)
		const current = settings().profile
		if (id && !ported.accounts[id] && hasAnything(current)) {
			writeSection('accounts', { ...ported.accounts, [id]: profileToData(current) })
			writeSection('enabled', { ...ported.enabled, [id]: true })
		}
	} catch {
		// Nothing saved yet is not a failure.
	}
	try {
		syncFromStorage()
	} catch {
		// The screen starts empty rather than not at all.
	}
	try {
		projectToProfile()
	} catch {
		// The drawing side catches up on the next save.
	}
}

/** Copies the signed-in account's saved profile into the shape the drawing code reads. */
let projectSaid = false

export function projectToProfile(): void {
	// An unread document is not an empty profile: wait for it rather than drawing nothing and saving that
	if (!portedLoaded()) {
		whenLoaded(() => projectToProfile())
		return
	}
	const id = signedInId()
	if (!id) {
		log("project: no account signed in, nothing to draw")
		return
	}
	const ported = readPorted()
	const data = ported.accounts[id]
	const current = settings().profile
	// A record that is there but carries no flag is not a look to throw away: only an explicit false clears it
	if (!data && hasAnything(current)) {
		// A record that could not be read is not an empty look: the saved one stays until the document answers
		log('project: no record read for this account, the saved look stays')
		return
	}
	const next = data && ported.enabled[id] !== false ? dataToProfile(data) : {}
	const fields = Object.keys(next).length
	if (JSON.stringify(current) === JSON.stringify(next)) return
	saveProfile(next)
	if (!projectSaid) {
		projectSaid = true
		log(`project: drew ${fields} fields`)
	}
	redraw()
}

function put<T extends object>(target: T, key: string, value: unknown): void {
	if (value === undefined || value === null || value === '') return
	if (Array.isArray(value) && value.length === 0) return
	if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0) return
	;(target as any)[key] = value
}

/** The drawn profile in the screen's shape: what stands in for the record when the document has not been read yet. */
export function drawnData(): CustomProfileData | null {
	try {
		const profile = settings().profile
		if (!hasAnything(profile)) return null
		const data = profileToData(profile)
		return Object.keys(data).length ? data : null
	} catch {
		return null
	}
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
	put(cosmetics, 'decorationHash', data.decorationAssetHash)
	put(cosmetics, 'effect', data.profileEffectId)
	put(cosmetics, 'frame', data.profileFrameId)
	put(cosmetics, 'nameplateSku', data.nameplate?.skuId)
	put(cosmetics, 'nameplateAsset', data.nameplate?.asset)
	put(cosmetics, 'nameplateLabel', data.nameplate?.label)
	put(cosmetics, 'nameplatePalette', data.nameplate?.palette)
	put(cosmetics, 'nameFont', data.displayNameStyles?.fontId)
	put(cosmetics, 'nameEffect', data.displayNameStyles?.effectId)
	put(cosmetics, 'nameColors', data.displayNameStyles?.colors)
	put(cosmetics, 'nameColorsByEffect', data.displayNameColors)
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
	copy('decorationAssetHash', cosmetics.decorationHash)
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
	if (cosmetics.nameColorsByEffect && typeof cosmetics.nameColorsByEffect === 'object') {
		data.displayNameColors = cosmetics.nameColorsByEffect as Record<string, number[]>
	}
	return data
}
