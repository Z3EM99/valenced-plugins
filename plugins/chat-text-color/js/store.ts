/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { useEffect, useState } from 'react'
import { hexToHsl } from './colour'

/** One colour for every message, or a rainbow that walks the wheel message by message. */
export type Mode = 'solid' | 'rainbow'
/** Everyone's messages, or only the ones this phone sent. */
export type ApplyTo = 'all' | 'mine'
/** Which chats the colour goes in. */
export type Chats = 'all' | 'servers' | 'dms'
/** Where a username takes its colour: DMs only, or everywhere. */
export type UsernameWhere = 'dms' | 'all'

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

/** One DM left out of the colours. */
export interface BlockedDm {
	/** The Discord user id, so the block follows the person and not the name. */
	id: string
	/** The name to show in the list, kept so it reads right before Discord has them. */
	name: string
	/** The avatar hash Discord gave them, so their picture shows in the list. */
	avatar?: string
}

/** One server left out of the colours. */
export interface BlockedServer {
	/** The Discord server id. */
	id: string
	/** The server's name, kept so the list reads right before Discord has it. */
	name: string
	/** The icon hash Discord gave the server, so its picture shows in the list. */
	icon?: string
}

/** The username colours, which are their own choice and never touch message text. */
export interface Usernames {
	enabled: boolean
	/** The colour every name takes, as #RRGGBB. */
	colour: string
	/** The hue and saturation behind that colour, so brightness can move on its own. */
	hue: number
	sat: number
	where: UsernameWhere
	/** People whose name keeps a colour of its own. */
	people: Person[]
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
	/** DMs that keep Discord's own colour, whatever the settings say. */
	blockedDms: BlockedDm[]
	/** Servers that keep Discord's own colour, whatever the settings say. */
	blockedServers: BlockedServer[]
	usernames: Usernames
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
	blockedDms: [],
	blockedServers: [],
	usernames: {
		// Off until it is asked for, so nothing about the app changes on an update.
		enabled: false,
		colour: '#5DADEC',
		hue: 207,
		sat: 79,
		where: 'all',
		people: [],
	},
}

export const MIN_CYCLE = 6
export const MAX_CYCLE = 48

const HEX = /^#[0-9a-fA-F]{6}$/

/** eslint-disable-next-line @typescript-eslint/no-explicit-any */
let storage: any = null
/**
 * The settings as the screen has them right now.
 *
 * The storage object only tells its listeners about a change after the file has
 * been written, so a tap used to sit unanswered for however long that write took.
 * This copy is what the screens read: it moves the moment a control is tapped,
 * and the file is written behind it.
 */
let current: Settings | null = null
const listeners = new Set<() => void>()
let writeTimer: any = null
let waiting: Settings | null = null

function announce(): void {
	for (const listener of Array.from(listeners)) {
		try {
			listener()
		} catch {
			// A screen that is already gone must not stop the others.
		}
	}
}

/**
 * Points the store at the plugin's storage. Safe to call on every render: the
 * same storage is left alone, and nothing here tells a screen to redraw. A
 * screen only ever hears about a change from a tap or from the file loading.
 */
export function bind(next: unknown): void {
	if (next === storage) return
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	storage = next as any
	current = null
	try {
		// Mode 2 is a load from the file: take what the file says.
		storage?.subscribe?.((_update: unknown, mode: number) => {
			if (mode !== 2) return
			current = null
			announce()
		})
	} catch {
		// No storage to follow.
	}
}

function colourOf(value: unknown, fallback: string): string {
	return typeof value === 'string' && HEX.test(value)
		? value.toUpperCase()
		: fallback
}

function hslOf(
	colour: string,
	hue: unknown,
	sat: unknown,
	trusted: boolean,
): { hue: number; sat: number } {
	const hsl = hexToHsl(colour)
	return {
		hue:
			trusted && typeof hue === 'number' && Number.isFinite(hue)
				? ((hue % 360) + 360) % 360
				: hsl.hue,
		sat:
			trusted && typeof sat === 'number' && Number.isFinite(sat)
				? Math.min(100, Math.max(0, sat))
				: hsl.sat,
	}
}

/** The stored settings, with anything missing or out of range put back. */
function normalise(stored: Partial<Settings> | null | undefined): Settings {
	const raw = stored ?? {}
	const mode: Mode = raw.mode === 'rainbow' ? 'rainbow' : 'solid'
	const colour = colourOf(raw.colour, DEFAULTS.colour)
	// The old default was a bright mint at lightness 65. Brightness is now the
	// plugin's own control, so anyone still on that default moves to the middle.
	const settled = colour === '#57F287' ? DEFAULTS.colour : colour
	const cycle = Math.min(
		MAX_CYCLE,
		Math.max(MIN_CYCLE, Math.round(Number(raw.cycle) || DEFAULTS.cycle)),
	)
	const hsl = hslOf(settled, raw.hue, raw.sat, colour === settled)
	const applyTo: ApplyTo = raw.applyTo === 'mine' ? 'mine' : 'all'
	const chats: Chats =
		raw.chats === 'servers' || raw.chats === 'dms' ? raw.chats : 'all'
	return {
		mode,
		colour: settled,
		hue: hsl.hue,
		sat: hsl.sat,
		cycle,
		applyTo,
		chats,
		people: peopleOf(raw.people),
		blockedDms: blockedDmsOf(raw.blockedDms),
		blockedServers: blockedServersOf(raw.blockedServers),
		usernames: usernamesOf(raw.usernames),
	}
}

/** The username colours, with anything broken put back. */
function usernamesOf(stored: unknown): Usernames {
	const raw = (stored ?? {}) as Partial<Usernames>
	const colour = colourOf(raw.colour, DEFAULTS.usernames.colour)
	const hsl = hslOf(colour, raw.hue, raw.sat, true)
	return {
		enabled: raw.enabled === true,
		colour,
		hue: hsl.hue,
		sat: hsl.sat,
		where: raw.where === 'dms' ? 'dms' : 'all',
		people: peopleOf(raw.people),
	}
}

/** A list of people, with anything broken or doubled dropped. */
function peopleOf(stored: unknown): Person[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const people: Person[] = []
	for (const entry of stored) {
		const person = entry as Partial<Person> | null
		const id = typeof person?.id === 'string' ? person.id.trim() : ''
		const colour =
			typeof person?.colour === 'string' && HEX.test(person.colour)
				? person.colour.toUpperCase()
				: ''
		if (!id || !colour || seen.has(id)) continue
		seen.add(id)
		const hsl = hslOf(colour, person?.hue, person?.sat, true)
		const name =
			typeof person?.name === 'string' && person.name.trim()
				? person.name.trim()
				: 'Someone'
		const avatar =
			typeof person?.avatar === 'string' && person.avatar.trim()
				? person.avatar.trim()
				: undefined
		people.push({ id, name, avatar, colour, hue: hsl.hue, sat: hsl.sat })
	}
	return people
}

/** A list of DMs left out, with anything broken or doubled dropped. */
function blockedDmsOf(stored: unknown): BlockedDm[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const list: BlockedDm[] = []
	for (const entry of stored) {
		const dm = entry as Partial<BlockedDm> | null
		const id = typeof dm?.id === 'string' ? dm.id.trim() : ''
		if (!id || seen.has(id)) continue
		seen.add(id)
		list.push({
			id,
			name:
				typeof dm?.name === 'string' && dm.name.trim()
					? dm.name.trim()
					: 'Someone',
			avatar:
				typeof dm?.avatar === 'string' && dm.avatar.trim()
					? dm.avatar.trim()
					: undefined,
		})
	}
	return list
}

/** A list of servers left out, with anything broken or doubled dropped. */
function blockedServersOf(stored: unknown): BlockedServer[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const list: BlockedServer[] = []
	for (const entry of stored) {
		const server = entry as Partial<BlockedServer> | null
		const id = typeof server?.id === 'string' ? server.id.trim() : ''
		if (!id || seen.has(id)) continue
		seen.add(id)
		list.push({
			id,
			name:
				typeof server?.name === 'string' && server.name.trim()
					? server.name.trim()
					: 'A server',
			icon:
				typeof server?.icon === 'string' && server.icon.trim()
					? server.icon.trim()
					: undefined,
		})
	}
	return list
}

/**
 * Whether a message keeps Discord's own colour because its chat is left out.
 * The blacklist is the one setting nothing overrides, not even a colour given
 * to that person, so a chat left out is never a surprise.
 */
export function isBlocked(
	settings: Settings,
	authorId: string | undefined,
	guildId: string | undefined,
): boolean {
	if (
		guildId &&
		settings.blockedServers.some(server => server.id === guildId)
	) {
		return true
	}
	return Boolean(authorId && settings.blockedDms.some(dm => dm.id === authorId))
}

/** Adds a DM to the list, or replaces the entry already there. */
export function withBlockedDm(
	list: BlockedDm[],
	entry: BlockedDm,
): BlockedDm[] {
	const at = list.findIndex(item => item.id === entry.id)
	if (at === -1) return [...list, entry]
	const next = list.slice()
	next[at] = entry
	return next
}

/** Adds a server to the list, or replaces the entry already there. */
export function withBlockedServer(
	list: BlockedServer[],
	entry: BlockedServer,
): BlockedServer[] {
	const at = list.findIndex(item => item.id === entry.id)
	if (at === -1) return [...list, entry]
	const next = list.slice()
	next[at] = entry
	return next
}

/** The stored settings, read once and kept until something changes. */
export function settings(): Settings {
	if (!current) current = normalise(storage?.cache)
	return current
}

/** Writes the settings behind the screen, once the taps have settled. */
function save(next: Settings): void {
	waiting = next
	if (writeTimer != null) return
	writeTimer = setTimeout(() => {
		writeTimer = null
		const pending = waiting
		waiting = null
		if (pending) void storage?.set?.(pending, true)
	}, 80)
}

export function update(patch: Partial<Settings>): void {
	const next = normalise({ ...settings(), ...patch })
	current = next
	announce()
	save(next)
}

/** The username colours, which never touch the message text settings. */
export function updateUsernames(patch: Partial<Usernames>): void {
	update({ usernames: { ...settings().usernames, ...patch } })
}

/** The colour this person was given, if they have one. */
export function personFor(settings: Settings, id: string): Person | undefined {
	return settings.people.find(person => person.id === id)
}

/** The colour this person's name was given, if they have one. */
export function usernamePersonFor(
	settings: Settings,
	id: string,
): Person | undefined {
	return settings.usernames.people.find(person => person.id === id)
}

/**
 * The colour a name should take, as #RRGGBB, or null when names stay Discord's
 * own. A person with a colour of their own keeps it; everyone else takes the one
 * colour, in the chats the setting allows.
 */
export function usernameHexFor(
	settings: Settings,
	personId: string | undefined,
	inServer: boolean,
): string | null {
	const names = settings.usernames
	if (!names.enabled) return null
	if (inServer && names.where === 'dms') return null
	if (personId) {
		const person = usernamePersonFor(settings, personId)
		if (person) return person.colour
	}
	return names.colour
}

/** Adds a person, or replaces the colour of one already on the list. */
export function withPerson(people: Person[], person: Person): Person[] {
	const at = people.findIndex(entry => entry.id === person.id)
	if (at === -1) return [...people, person]
	const next = people.slice()
	next[at] = person
	return next
}

/** Reads the settings and redraws when they change, on the tap itself. */
export function useSettings(): Settings {
	const [, setTick] = useState(0)
	useEffect(() => {
		const listener = () => setTick(tick => tick + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])
	return settings()
}
