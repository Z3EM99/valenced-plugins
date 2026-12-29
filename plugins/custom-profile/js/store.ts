/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * What the plugin saves, and the version counter the drawing code watches: a
 * save bumps it, and everything that draws a profile builds itself again.
 */
import { Stores } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'
import { noteError } from './log'

/** A badge the plugin can draw: its name, and the picture Discord serves for it. */
export interface BadgeChoice {
	id: string
	description?: string
	/** The full https link Discord gives a badge. */
	url: string
	/** The badge's own icon hash, when it came with one. */
	icon?: string
}

/** Every badge picture seen on a real profile, so the picker has something to show. */
export interface BadgeArt {
	description?: string
	url: string
	icon?: string
}

/** Badges, as far as a client can draw them. */
export interface Badges {
	/** The ones picked from the library, drawn from their own picture links. */
	chosen?: BadgeChoice[]
	/** The evolving Nitro badge, 0 to 20. */
	nitroLevel?: number
	/** The "originally known as" badge, with the name it shows. */
	oldName?: string
	/** Gifting badge tier, 0 to 3. */
	giftTier?: number
	/** Server booster badge, in months, 0 to 30. */
	boostMonths?: number
	/** Extra badge ids, as Discord's own badge list names them. */
	customIds?: string[]
	/** Discord's own bitfield for the badges that are flags rather than items. */
	flags?: number
	/** Tiered badges by name, for the ones that have levels. */
	tiered?: Record<string, number>
}

/** Things from Discord's shop, by id. */
export interface Cosmetics {
	/** Avatar decoration: the sku the record names, and the asset Discord builds its picture from. */
	decoration?: string
	decorationHash?: string
	/** Profile effect sku id. */
	effect?: string
	/** Profile frame sku id. */
	frame?: string
	/** Nameplate sku id, its asset and its palette name. */
	nameplateSku?: string
	nameplateAsset?: string
	nameplateLabel?: string
	nameplatePalette?: string
	/** Display name style: font id, effect id and up to two colours. */
	nameFont?: number
	nameEffect?: number
	nameColors?: number[]
}

export interface Profile {
	username?: string
	globalName?: string
	avatar?: string
	banner?: string
	bio?: string
	pronouns?: string
	/** Accent colour as 0xRRGGBB; a second one makes the gradient. */
	color1?: number
	color2?: number
	/** Shown as the account's age, YYYY-MM-DD. */
	createdAt?: string
	/** Whether the profile is drawn as a Nitro one, which allows a gradient. */
	nitro?: boolean
	/** When the Nitro badge says the account subscribed, YYYY-MM-DD. */
	nitroSince?: string
	/** Local display only: never drawn from anyone else's profile, never sent anywhere. */
	email?: string
	phone?: string
	badges?: Badges
	cosmetics?: Cosmetics
}

export interface Preset {
	name: string
	profile: Profile
}

/** What the editor screen keeps, per account: its profile, whether it is on, its presets and its badge layout. */
export interface PortedSaved {
	accounts?: Record<string, any>
	enabled?: Record<string, boolean>
	presets?: Record<string, any>
	layouts?: Record<string, any>
}

export interface Settings {
	enabled: boolean
	profile: Profile
	presets: Preset[]
	/** Badge pictures collected from profiles as they are read. */
	badgeArt: Record<string, BadgeArt>
	/** The editor screen's own record, kept in the same document. */
	ported?: PortedSaved
	/** Whether the profile screen shows the custom look too. Off unless he turns it on. */
	lookInEdit: boolean
	/** Whether the row draws every badge he has instead of collapsing the rest behind a "+N". */
	showAllBadges: boolean
	/** Whether the shop draws the item he is wearing first, so he does not have to search for it. */
	chosenFirst: boolean
}

export const DEFAULTS: Settings = {
	enabled: true,
	profile: {},
	presets: [],
	badgeArt: {},
	ported: { accounts: {}, enabled: {}, presets: {}, layouts: {} },
	lookInEdit: false,
	showAllBadges: false,
	// On by default: he asked for his own item to be first in the shop, and a switch is there to turn it off
	chosenFirst: true,
}

let storage: JsonStorage<Settings> | null = null
let version = 0
let onChange: () => void = () => {}

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

/**
 * The document is handed over while the app is starting, where nothing may be
 * read, and bound the first time a screen is opened.
 */
let pending: JsonStorage<Settings> | null = null

export function keepStorage(next: JsonStorage<Settings> | null): void {
	pending = next
	// Bound here and now: the newest document wins, and a later start replaces it. Waiting for the first screen to
	// bind meant two sides could end up writing to two different documents.
	if (next) storage = next
}

/** Lets go of one document, and only if it is still the one bound. */
export function releaseStorage(which: JsonStorage<Settings> | null): void {
	if (storage === which) storage = null
	if (pending === which) pending = null
}

export function ensureBound(): void {
	if (pending && !storage) bind(pending)
}

/** Runs after every save, so open screens redraw. */
export function setChangeHandler(handler: () => void): void {
	onChange = handler
}

export function settings(): Settings {
	ensureBound()
	const cached = storage?.cache as Partial<Settings> | undefined
	return {
		enabled: cached?.enabled ?? DEFAULTS.enabled,
		profile: { ...(cached?.profile ?? {}) },
		presets: Array.isArray(cached?.presets) ? [...(cached?.presets as Preset[])] : [],
		badgeArt: { ...(cached?.badgeArt ?? {}) },
		// The editor's own record lives in this document; a save that left it out would delete it
		ported: (cached?.ported ?? DEFAULTS.ported) as PortedSaved,
		// Always on: the switch was taken out of the settings screen, and the look is drawn wherever he edits
		lookInEdit: true,
		showAllBadges: cached?.showAllBadges === true,
		chosenFirst: cached?.chosenFirst !== false,
	}
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Bumped when something drawn has changed without a save, such as the badge directory arriving. */
export function bumpVersion(): void {
	version++
}

/** Bumped on every save; anything cached against the old number is stale. */
export function dataVersion(): number {
	return version
}

export function save(next: Settings): void {
	try {
		// Merged, never replaced: the same document holds the editor's record under `ported`, and that section is
		// written by the editor alone. Sending it from here would put back whatever this side last read, so a screen
		// saving a name and a screen saving badges could each wipe the other. The document keeps what it holds.
		ensureBound()
		const { ported: _editorRecord, ...mine } = next as Settings & { ported?: unknown }
		// Nothing is written over a document that has not loaded yet
		const target = storage as any
		if (target && target.loaded !== true) {
			void Promise.resolve(target.get?.())
				.then(() => target.set?.(mine))
				.catch(() => undefined)
		} else {
			void storage?.set?.(mine)
		}
	} catch {
		// A profile that cannot be stored still applies until the app closes.
	}
	version++
	try {
		onChange()
	} catch {
		// Redrawing is best effort.
	}
}

export function saveProfile(profile: Profile): void {
	save({ ...settings(), profile })
}

export function setLookInEdit(lookInEdit: boolean): void {
	save({ ...settings(), lookInEdit })
}

export function setShowAllBadges(showAllBadges: boolean): void {
	save({ ...settings(), showAllBadges })
}

export function setChosenFirst(chosenFirst: boolean): void {
	save({ ...settings(), chosenFirst })
}

export function setEnabled(enabled: boolean): void {
	save({ ...settings(), enabled })
}

/**
 * Keeps a badge picture the client has already been given, once per badge id.
 *
 * Written as a merge into the document, never a replacement: the same document holds the profile, the editor's record
 * and the switches, and a replace here would take all of them with it the first time a picture was remembered.
 */
export function rememberBadge(id: string, art: BadgeArt): void {
	const current = settings()
	if (!id || !art.url || current.badgeArt[id]?.url === art.url) return
	const next = { ...current.badgeArt, [id]: art }
	// The library grows as profiles are read; it is not a profile change.
	try {
		ensureBound()
		void storage?.set?.({ badgeArt: next })
	} catch (error) {
		noteError('badge art: write', error)
		// Losing a picture only costs a thumbnail.
	}
}

export function addPreset(name: string, profile: Profile): void {
	const current = settings()
	const clean = name.trim().slice(0, 40) || 'Preset'
	save({ ...current, presets: [...current.presets, { name: clean, profile }] })
}

export function removePreset(index: number): void {
	const current = settings()
	save({ ...current, presets: current.presets.filter((_, at) => at !== index) })
}

/** The signed-in account, the only one this plugin draws over. */
export function myId(): string | undefined {
	try {
		const id = (Stores as any)?.AuthenticationStore?.getId?.()
		return typeof id === 'string' && id ? id : undefined
	} catch {
		return undefined
	}
}

/** Whether a profile has anything in it worth drawing. */
export function hasAnything(profile: Profile): boolean {
	const plain = Object.entries(profile).filter(
		([, value]) => value !== undefined && value !== '' && value !== null,
	)
	if (plain.length > 0) return true
	const badges = profile.badges
	if (badges && Object.values(badges).some(value => value !== undefined && value !== '')) return true
	const cosmetics = profile.cosmetics
	if (cosmetics && Object.values(cosmetics).some(value => value !== undefined && value !== '')) return true
	return false
}

/** #RRGGBB to the number Discord stores, or undefined when it is not a colour. */
export function parseHex(value: string): number | undefined {
	const clean = value.trim().replace(/^#/, '')
	if (!/^[0-9a-fA-F]{6}$/.test(clean)) return undefined
	return Number.parseInt(clean, 16)
}

export function toHex(value: number | undefined): string {
	if (typeof value !== 'number' || !Number.isFinite(value)) return ''
	return `#${(value & 0xffffff).toString(16).toUpperCase().padStart(6, '0')}`
}

/** One step between two colours, 0 to 1, for the banner's bands. */
export function mix(from: number, to: number, at: number): string {
	const a = [from >> 16 & 0xff, from >> 8 & 0xff, from & 0xff]
	const b = [to >> 16 & 0xff, to >> 8 & 0xff, to & 0xff]
	const channels = a.map((value, index) => Math.round(value + (b[index] - value) * at))
	return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`
}

/** The colours a gradient runs between: the two set, or one and its darker half. */
export function gradientPair(profile: Profile): [number, number] | null {
	const first = profile.color1
	const second = profile.color2
	if (typeof first === 'number' && typeof second === 'number') return [first, second]
	if (typeof first === 'number') return [first, darken(first, 0.45)]
	if (typeof second === 'number') return [darken(second, 0.45), second]
	return null
}

function darken(color: number, amount: number): number {
	const r = Math.round((color >> 16 & 0xff) * (1 - amount))
	const g = Math.round((color >> 8 & 0xff) * (1 - amount))
	const b = Math.round((color & 0xff) * (1 - amount))
	return (r << 16) | (g << 8) | b
}
