/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { callNativeMethodSync } from '@valenced/modules/native'
import { roleText } from './color'
import { log, noteError } from './log'
import { isBlocked, settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

/** How many rows are described in full, so the log stays readable. */
const DETAIL_ROWS = 3
/** How often the running counts are written out. */
const SUMMARY_EVERY = 100

interface RowMessage {
	id?: string
	authorId?: string
	guildId?: string
	channelId?: string
	textColor?: number | null
	roleColor?: number | null
	usernameColor?: number | null
	authorColor?: number | null
	nameColor?: number | null
	displayNameColor?: number | null
	colorString?: string | null
}

interface Row {
	type?: number
	message?: RowMessage
}

/**
 * The stops the jar draws each author's text with, by author id.
 *
 * The row still carries the primary colour, so a message reads even when the jar
 * is not there; this map is what turns that colour into the whole gradient on the
 * Android side. It is pushed whole whenever it changes, because the jar keeps
 * nothing but the last map it was given.
 */
const stopsByAuthor = new Map<string, string[]>()

/** The last map sent, so an unchanged map is never sent twice. */
let pushedRoles = ''

/** Sends the whole map, or nothing when it has not changed. */
function pushRoles(): void {
	const payload: Record<string, string[]> = {}
	for (const [authorId, stops] of stopsByAuthor) {
		if (stops.length > 1) payload[authorId] = stops
	}
	const json = JSON.stringify(payload)
	if (json === pushedRoles) return
	pushedRoles = json
	const authors = Object.keys(payload).length
	const colours = Object.values(payload).reduce((sum, stops) => sum + stops.length, 0)
	log(`setRoles: ${authors} ${authors === 1 ? 'author' : 'authors'}, ${colours} colours`)
	try {
		callNativeMethodSync('com.z3em99.role-text-color.setRoles', [json])
	} catch (error) {
		noteError('setRoles', error)
	}
}

/** Gives one author their stops, and sends the map when that changed anything. */
function setAuthorStops(authorId: string, stops: string[]): void {
	const before = stopsByAuthor.get(authorId)
	if (
		before &&
		before.length === stops.length &&
		before.every((stop, index) => stop === stops[index])
	) {
		return
	}
	stopsByAuthor.set(authorId, stops)
	pushRoles()
}

/** Takes an author out of the map: a blocked author, or a role that is one colour. */
function dropAuthor(authorId: string): void {
	if (!stopsByAuthor.delete(authorId)) return
	pushRoles()
}

/**
 * Leaves nothing behind: the map goes, and the jar is told to clear what it holds.
 * Called when the plugin stops, so a stopped plugin paints no gradient.
 */
export function clearRoles(): void {
	stopsByAuthor.clear()
	pushedRoles = ''
	try {
		callNativeMethodSync('com.z3em99.role-text-color.clear', [])
	} catch (error) {
		noteError('clear', error)
	}
}

/**
 * The authors this client has already been asked for.
 *
 * The member store holds only the members this client fetched itself, so an
 * author outside that set has no record and no colours until something asks for
 * them. Each author is asked for once: the member arrives on the gateway, lands
 * in the member store, and every row drawn from then on finds it.
 */
const requested = new Set<string>()

/** How many authors have been asked for. */
let asked = 0

/** Whether the log has already said what this build does with members. */
let saidAboutMembers = false

/** A ceiling, so one busy server cannot turn into a stream of member requests. */
const REQUEST_LIMIT = 500

/** Asks the client for a member it has not loaded, once per author. */
function requestMember(guildId: string, authorId: string): void {
	const key = `${guildId}:${authorId}`
	if (requested.has(key)) return
	if (asked >= REQUEST_LIMIT) return
	requested.add(key)
	try {
		const requester = (Stores as unknown as Record<string, any>)
			?.GuildMemberRequesterStore
		if (typeof requester?.requestMember === 'function') {
			requester.requestMember(guildId, authorId)
		} else if (typeof requester?.requestMembers === 'function') {
			requester.requestMembers(guildId, [authorId])
		} else {
			if (!saidAboutMembers) {
				saidAboutMembers = true
				log(
					'this build has no member requester, so members it has not loaded stay unknown',
				)
			}
			return
		}
		asked++
		if (!saidAboutMembers) {
			saidAboutMembers = true
			log('asked the client for members it had not loaded')
		}
	} catch (error) {
		noteError('requestMember', error)
	}
}

let seen = 0
let coloured = 0
let noMember = 0
let noColour = 0
let blocked = 0
let detailed = 0
let saidNoTextField = false

function guildOfChannel(channelId: string | undefined): string | undefined {
	if (!channelId) return undefined
	try {
		const channel = (
			Stores.ChannelStore as unknown as {
				getChannel(
					id: string,
				): { guildId?: string; guild_id?: string } | undefined
			}
		)?.getChannel?.(channelId)
		return channel?.guildId ?? channel?.guild_id ?? undefined
	} catch {
		return undefined
	}
}

const hex = (color: number): string =>
	`#${(color >>> 0).toString(16).padStart(8, '0').slice(2)}`

/** The colour-looking fields a row carries, so the log shows what this build sends. */
function colorFields(message: RowMessage): string {
	const fields: string[] = []
	for (const [key, value] of Object.entries(message)) {
		if (!/colou?r/i.test(key)) continue
		fields.push(
			`${key}=${typeof value === 'number' ? hex(value) : String(value)}`,
		)
	}
	return fields.length > 0 ? fields.join(' ') : 'none'
}

/**
 * Gives a message row the colour of its author's top role. Runs on every row
 * Discord generates, so it copies the message instead of writing to it, and
 * leaves anything it cannot colour exactly as Discord drew it.
 */
export function styleRow(row: Row | undefined, args: unknown): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row

	const current = settings()
	if (!current.enabled) return row

	const message = row.message
	if (!message?.authorId) return row

	const guildId = message.guildId ?? guildOfChannel(message.channelId)
	if (!guildId) return row

	// A server or a member left out of the colours is drawn exactly as Discord
	// draws it, before any colour is worked out for it.
	if (isBlocked(current, message.authorId, guildId)) {
		// A blocked author is drawn exactly as Discord draws them, so any stops the
		// jar still holds for them go.
		dropAuthor(message.authorId)
		blocked++
		if (blocked === 1) {
			log('a blacklisted server or member was left alone')
		}
		return row
	}

	seen++

	if (!saidNoTextField && !('textColor' in message)) {
		saidNoTextField = true
		log(
			`this build's message rows carry no textColor field: ${colorFields(message)}`,
		)
	}

	const text = roleText(guildId, message.authorId, message)

	if (detailed < DETAIL_ROWS) {
		detailed++
		log(`row ${message.id ?? '?'}: ${colorFields(message)}`)
		log(
			text.color == null
				? `row ${message.id ?? '?'}: no colour (${text.reason})`
				: `row ${message.id ?? '?'}: ${hex(text.color)} from ${text.source}`,
		)
	}

	if (text.color == null) {
		// Nothing to draw, so nothing for the jar to hold for this author either.
		dropAuthor(message.authorId)
		if (text.member) noColour++
		else {
			noMember++
			// No record for this author: ask the client for the member, so the next
			// row from them has one.
			requestMember(guildId, message.authorId)
		}
		if (seen % SUMMARY_EVERY === 0) {
			log(
				`rows ${seen}: coloured ${coloured}, no member ${noMember}, no colour ${noColour}`,
			)
		}
		return row
	}

	if (text.colors.length > 1) {
		// The jar draws the whole gradient; the row keeps the primary colour under it,
		// so a build without the jar still shows a readable message.
		setAuthorStops(message.authorId, text.colors)
	} else {
		// One colour is a plain colour, and a plain colour is the row's own field.
		dropAuthor(message.authorId)
	}

	coloured++
	if (seen % SUMMARY_EVERY === 0) {
		log(
			`rows ${seen}: coloured ${coloured}, no member ${noMember}, no colour ${noColour}`,
		)
	}

	if (message.textColor === text.color) return row
	return { ...row, message: { ...message, textColor: text.color } }
}

/** A new chat view starts with a fresh set of notes. */
export function forgetNoted(): void {
	stopsByAuthor.clear()
	pushedRoles = ''
	seen = 0
	coloured = 0
	noMember = 0
	noColour = 0
	blocked = 0
	detailed = 0
	saidNoTextField = false
}
