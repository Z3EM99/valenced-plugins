/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * What the plugin saves, and the version counter the drawing code watches: a
 * save bumps it, and everything that draws a profile builds itself again.
 */
import { Stores } from '@valenced/discord/flux'
import type { JsonStorage } from '@valenced/json-storage'

/** The parts of a profile this version can change. */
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
}

export interface Settings {
	enabled: boolean
	profile: Profile
}

export const DEFAULTS: Settings = {
	enabled: true,
	profile: {},
}

let storage: JsonStorage<Settings> | null = null
let version = 0
let onChange: () => void = () => {}

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

/** Runs after every save, so open screens redraw. */
export function setChangeHandler(handler: () => void): void {
	onChange = handler
}

export function settings(): Settings {
	const cached = storage?.cache as Partial<Settings> | undefined
	return {
		enabled: cached?.enabled ?? DEFAULTS.enabled,
		profile: { ...(cached?.profile ?? {}) },
	}
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

/** Bumped on every save; anything cached against the old number is stale. */
export function dataVersion(): number {
	return version
}

export function save(next: Settings): void {
	try {
		void storage?.set?.(next, true)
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

export function setEnabled(enabled: boolean): void {
	save({ ...settings(), enabled })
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
	return Object.values(profile).some(value => value !== undefined && value !== '')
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
