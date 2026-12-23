/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

/** One colour for every message, or a rainbow that walks the wheel message by message. */
export type Mode = 'solid' | 'rainbow'
/** Everyone's messages, or only the ones this phone sent. */
export type ApplyTo = 'all' | 'mine'
/** Which chats the colour goes in. */
export type Chats = 'all' | 'servers' | 'dms'

/** One person with a colour of their own. */
export interface Person {
	/** The Discord user id, so the colour follows the person and not the name. */
	id: string
	/** The name to show in the list, kept so it reads right before Discord has them. */
	name: string
	/** The avatar hash Discord gave them, so their picture shows in the list. */
	avatar?: string
	/** The colour as #RRGGBB, with its brightness already in it. */
	colour: string
	/** The hue and saturation behind that colour, so brightness can move on its own. */
	hue: number
	sat: number
}

export interface Settings {
	mode: Mode
	/** The solid colour, as #RRGGBB. */
	colour: string
	/** The hue and saturation behind that colour, so brightness can move on its own. */
	hue: number
	sat: number
	/** How many messages it takes to go round the whole wheel. */
	cycle: number
	applyTo: ApplyTo
	chats: Chats
	/** People whose messages keep a colour of their own. */
	people: Person[]
}

export const DEFAULTS: Settings = {
	mode: 'solid',
	// A mint at the middle of the brightness range, so a fresh start is not bright.
	colour: '#30CF72',
	hue: 145,
	sat: 62,
	cycle: 12,
	applyTo: 'all',
	chats: 'all',
	people: [],
}

export const MIN_CYCLE = 6
export const MAX_CYCLE = 48

import { hexToHsl } from './colour'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	storage = next as any
}

/** The stored settings, with anything missing or out of range put back. */
export function settings(): Settings {
	const stored = (storage?.cache ?? {}) as Partial<Settings>
	const mode: Mode = stored.mode === 'rainbow' ? 'rainbow' : 'solid'
	const colour =
		typeof stored.colour === 'string' && /^#[0-9a-fA-F]{6}$/.test(stored.colour)
			? stored.colour.toUpperCase()
			: DEFAULTS.colour
	// The old default was a bright mint at lightness 65. Brightness is now the
	// plugin's own control, so anyone still on that default moves to the middle.
	const settled = colour === '#57F287' ? DEFAULTS.colour : colour
	const cycle = Math.min(
		MAX_CYCLE,
		Math.max(MIN_CYCLE, Math.round(Number(stored.cycle) || DEFAULTS.cycle)),
	)
	const hsl = hexToHsl(settled)
	const hue =
		colour === settled &&
		typeof stored.hue === 'number' &&
		Number.isFinite(stored.hue)
			? ((stored.hue % 360) + 360) % 360
			: hsl.hue
	const sat =
		colour === settled &&
		typeof stored.sat === 'number' &&
		Number.isFinite(stored.sat)
			? Math.min(100, Math.max(0, stored.sat))
			: hsl.sat
	const applyTo: ApplyTo = stored.applyTo === 'mine' ? 'mine' : 'all'
	const chats: Chats =
		stored.chats === 'servers' || stored.chats === 'dms' ? stored.chats : 'all'
	return {
		mode,
		colour: settled,
		hue,
		sat,
		cycle,
		applyTo,
		chats,
		people: peopleOf(stored.people),
	}
}

/** The people list, with anything broken or doubled dropped. */
function peopleOf(stored: unknown): Person[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const people: Person[] = []
	for (const entry of stored) {
		const person = entry as Partial<Person> | null
		const id = typeof person?.id === 'string' ? person.id.trim() : ''
		const colour =
			typeof person?.colour === 'string' &&
			/^#[0-9a-fA-F]{6}$/.test(person.colour)
				? person.colour.toUpperCase()
				: ''
		if (!id || !colour || seen.has(id)) continue
		seen.add(id)
		const hsl = hexToHsl(colour)
		const hue =
			typeof person?.hue === 'number' && Number.isFinite(person.hue)
				? ((person.hue % 360) + 360) % 360
				: hsl.hue
		const sat =
			typeof person?.sat === 'number' && Number.isFinite(person.sat)
				? Math.min(100, Math.max(0, person.sat))
				: hsl.sat
		const name =
			typeof person?.name === 'string' && person.name.trim()
				? person.name.trim()
				: 'Someone'
		const avatar =
			typeof person?.avatar === 'string' && person.avatar.trim()
				? person.avatar.trim()
				: undefined
		people.push({ id, name, avatar, colour, hue, sat })
	}
	return people
}

/** The colour this person was given, if they have one. */
export function personFor(settings: Settings, id: string): Person | undefined {
	return settings.people.find(person => person.id === id)
}

/** Adds a person, or replaces the colour of one already on the list. */
export function withPerson(people: Person[], person: Person): Person[] {
	const at = people.findIndex(entry => entry.id === person.id)
	if (at === -1) return [...people, person]
	const next = people.slice()
	next[at] = person
	return next
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
