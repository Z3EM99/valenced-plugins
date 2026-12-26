/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { colourFor, hexFor, toInt } from './colour'
import { log } from './log'
import { isBlocked, personFor, settings, usernameHexFor } from './store'
import type { Settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1
const SUMMARY_EVERY = 100

interface RowMessage {
	id?: string
	authorId?: string
	guildId?: string
	channelId?: string
	textColor?: number | null
	usernameColor?: number | string | null
}

interface Row {
	type?: number
	message?: RowMessage
}

let seen = 0
let applied = 0
let skipped = 0
let named = 0
const logged = new Set<string>()

/** One detail line per kind of row, so a long session still says what happened. */
function once(key: string, line: string): void {
	if (logged.has(key)) return
	logged.add(key)
	log(line)
}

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

function currentUserId(): string | undefined {
	try {
		const user = (
			Stores.UserStore as unknown as {
				getCurrentUser(): { id?: string } | undefined
			}
		)?.getCurrentUser?.()
		return user?.id
	} catch {
		return undefined
	}
}

/**
 * The colour this message's text should take, or null to leave Discord's own.
 * Runs only when a row is drawn, so it copies nothing it does not change.
 */
function textColour(
	current: Settings,
	message: RowMessage,
	guildId: string | undefined,
): number | null {
	// A person given a colour of their own keeps it in every chat, whatever the
	// other settings say, because it is the one choice made for that person.
	const person = message.authorId
		? personFor(current, message.authorId)
		: undefined
	if (person) {
		const own = toInt(person.colour)
		if (own != null) {
			seen++
			applied++
			once(
				`person ${person.id}`,
				`row ${message.id ?? person.id}: ${person.colour} (that person's own colour)`,
			)
			return own
		}
	}

	if (current.chats === 'servers' && !guildId) {
		skipped++
		once('dm', 'a DM message was left alone (Servers only)')
		return null
	}
	if (current.chats === 'dms' && guildId) {
		skipped++
		once('server', 'a server message was left alone (DMs only)')
		return null
	}

	if (current.applyTo === 'mine') {
		const me = currentUserId()
		if (!me || message.authorId !== me) {
			skipped++
			once(
				'other',
				"another person's message was left alone (Only my messages)",
			)
			return null
		}
	}

	const id = message.id ?? message.authorId ?? ''
	const colour = colourFor(current, id)
	if (colour == null) {
		skipped++
		once('nocolour', `no usable colour from ${current.mode}`)
		return null
	}

	seen++
	applied++
	once(
		'row',
		`row ${id}: ${hexFor(current, id)} (${current.mode}) from ${current.chats}/${current.applyTo}`,
	)
	if (seen % SUMMARY_EVERY === 0) {
		log(`rows ${seen}: applied ${applied}, skipped ${skipped}`)
	}
	return colour
}

/**
 * Colours one message row: its author's name, and its text.
 *
 * The name goes on `usernameColor`, the field Discord itself fills from a role
 * colour, so the chat draws it the way it draws a role's name. The text goes on
 * `textColor`, which is a different field, so the two never touch. Both are read
 * by the same row the chat list draws, which is why a DM and a server message
 * take the same path.
 */
export function styleRow(row: Row | undefined): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row

	const message = row.message
	if (!message || (!message.id && !message.authorId)) return row

	const current = settings()
	const guildId = message.guildId ?? guildOfChannel(message.channelId)

	// A chat left out of the colours is drawn exactly as Discord draws it: no
	// name colour and no text colour, whatever the other settings say.
	if (isBlocked(current, message.authorId, guildId)) {
		skipped++
		once(
			`blocked ${guildId ?? message.authorId ?? ''}`,
			'a blacklisted chat was left alone',
		)
		return row
	}

	let next = message

	// The row is read by Discord's native renderer, which parses this field as an
	// int: a "#RRGGBB" string there throws "Failed to parse literal as an int" and
	// takes the whole message with it. So the colour goes on as the same numeric
	// value textColor takes, and the log still shows the hex that was picked.
	const name = usernameHexFor(current, message.authorId, Boolean(guildId))
	const nameValue = name ? toInt(name) : null
	if (nameValue != null && message.usernameColor !== nameValue) {
		next = { ...next, usernameColor: nameValue }
		named++
		once(
			`name ${message.authorId ?? ''}`,
			`row ${message.id ?? ''}: the name takes ${name} (as ${nameValue})`,
		)
		if (named % SUMMARY_EVERY === 0) {
			log(`names ${named}: coloured`)
		}
	}

	const text = textColour(current, next, guildId)
	if (text != null && next.textColor !== text) {
		next = { ...next, textColor: text }
	}

	return next === message ? row : { ...row, message: next }
}

/** A new chat view starts with fresh counts. */
export function resetCounts(): void {
	seen = 0
	applied = 0
	skipped = 0
	named = 0
	logged.clear()
}
