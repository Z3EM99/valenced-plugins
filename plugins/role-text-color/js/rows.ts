/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { CLEAR_ROLES, SET_ROLES, callNative, describe } from './native'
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
 * The map the jar matches a row by: message id to the author and the stops to draw
 * that message's text with.
 *
 * Keyed by message id because the jar cannot read an author off a row on this build.
 * The author goes in each entry too, so a jar that can read either one matches. The
 * row still carries the primary colour, so a message reads even when the jar is not
 * there; this map is what turns that colour into the whole gradient on the Android
 * side. It is pushed whole whenever it changes, because the jar keeps nothing but the
 * last map it was given.
 */
const byMessage = new Map<string, { author: string; stops: string[] }>()

/** How many messages the map will hold before the oldest are dropped. */
const MAX_MESSAGES = 500

/** The last map sent, so an unchanged map is never sent twice. */
let pushedRoles = ''

/** How long a burst of rows is gathered before the map goes out. */
const PUSH_DELAY_MS = 300

/** A push already waiting, so a screenful of rows is one push and not fifty. */
let waiting: ReturnType<typeof setTimeout> | null = null

/** Records what one message should be drawn with. Returns whether it changed. */
function setMessageStops(messageId: string, author: string, stops: string[]): boolean {
	const before = byMessage.get(messageId)
	if (
		before &&
		before.author === author &&
		before.stops.length === stops.length &&
		before.stops.every((stop, index) => stop === stops[index])
	) {
		return false
	}
	byMessage.delete(messageId)
	byMessage.set(messageId, { author, stops: stops.slice() })
	while (byMessage.size > MAX_MESSAGES) {
		const oldest = byMessage.keys().next()
		if (oldest.done) break
		byMessage.delete(oldest.value)
	}
	return true
}

/** Takes one message out of the map. */
function dropMessage(messageId: string): void {
	if (byMessage.delete(messageId)) schedulePush()
}

/** Takes every message of one author out of the map: a blocked author. */
function dropAuthor(authorId: string): void {
	let changed = false
	for (const [messageId, entry] of Array.from(byMessage)) {
		if (entry.author === authorId) {
			byMessage.delete(messageId)
			changed = true
		}
	}
	if (changed) schedulePush()
}

/** Sends the whole map, or nothing when it has not changed. */
function pushRoles(): void {
	const payload: Record<string, { author: string; stops: string[] }> = {}
	for (const [messageId, entry] of byMessage) {
		if (entry.stops.length > 1) payload[messageId] = entry
	}
	const json = JSON.stringify(payload)
	if (json === pushedRoles) return
	pushedRoles = json
	const messages = Object.keys(payload).length
	let colours = 0
	for (const entry of Object.values(payload)) colours += entry.stops.length
	log(
		`setRoles: ${messages} ${messages === 1 ? 'message' : 'messages'}, ${colours} colours`,
	)
	const result = callNative(SET_ROLES, [json])
	log(
		`setRoles: ${SET_ROLES} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
	)
}

/**
 * Sends the map soon. Every row that changes it asks for this, and a burst of rows
 * becomes one push, so the log stays readable enough to answer a question about it.
 */
function schedulePush(): void {
	if (waiting != null) return
	try {
		waiting = setTimeout(() => {
			waiting = null
			pushRoles()
		}, PUSH_DELAY_MS)
	} catch {
		pushRoles()
	}
}

/**
 * Leaves nothing behind: the map goes, and the jar is told to clear what it holds.
 * Called when the plugin stops, so a stopped plugin paints no gradient.
 */
export function clearRoles(): void {
	if (waiting != null) {
		try {
			clearTimeout(waiting)
		} catch {
			// Nothing to cancel.
		}
		waiting = null
	}
	byMessage.clear()
	pushedRoles = ''
	const result = callNative(CLEAR_ROLES, [])
	log(
		`clearRoles: ${CLEAR_ROLES} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
	)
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
		// Nothing to draw, so nothing for the jar to hold for this message either.
		if (message.id) dropMessage(message.id)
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
		if (message.id && setMessageStops(message.id, message.authorId, text.colors)) {
			schedulePush()
		}
	} else if (message.id) {
		// One colour is a plain colour, and a plain colour is the row's own field.
		dropMessage(message.id)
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
	if (waiting != null) {
		try {
			clearTimeout(waiting)
		} catch {
			// Nothing to cancel.
		}
		waiting = null
	}
	byMessage.clear()
	pushedRoles = ''
	seen = 0
	coloured = 0
	noMember = 0
	noColour = 0
	blocked = 0
	detailed = 0
	saidNoTextField = false
}
