/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { colourFor, hexFor, toInt } from './colour'
import { log } from './log'
import { personFor, settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1
const SUMMARY_EVERY = 100

interface RowMessage {
	id?: string
	authorId?: string
	guildId?: string
	channelId?: string
	textColor?: number | null
}

interface Row {
	type?: number
	message?: RowMessage
}

let seen = 0
let applied = 0
let skipped = 0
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
				getChannel(id: string): { guildId?: string; guild_id?: string } | undefined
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
 * Colours one message row. The chat draws a message in a single colour, so the
 * colour goes on the message the row carries; a rainbow walks the wheel from
 * message to message instead of within one line.
 */
export function styleRow(row: Row | undefined): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row

	const message = row.message
	if (!message || (!message.id && !message.authorId)) return row

	const current = settings()
	const guildId = message.guildId ?? guildOfChannel(message.channelId)

	// A person given a colour of their own keeps it in every chat, whatever the
	// other settings say, because it is the one choice made for that person.
	const person = message.authorId
		? personFor(current, message.authorId)
		: undefined
	if (person) {
		const own = toInt(person.colour)
		if (own != null) {
			seen++
			if (message.textColor === own) return row
			applied++
			once(
				`person ${person.id}`,
				`row ${message.id ?? person.id}: ${person.colour} (that person's own colour)`,
			)
			return { ...row, message: { ...message, textColor: own } }
		}
	}

	if (current.chats === 'servers' && !guildId) {
		skipped++
		once('dm', 'a DM message was left alone (Servers only)')
		return row
	}
	if (current.chats === 'dms' && guildId) {
		skipped++
		once('server', 'a server message was left alone (DMs only)')
		return row
	}

	if (current.applyTo === 'mine') {
		const me = currentUserId()
		if (!me || message.authorId !== me) {
			skipped++
			once('other', 'another person\'s message was left alone (Only my messages)')
			return row
		}
	}

	const id = message.id ?? message.authorId ?? ''
	const colour = colourFor(current, id)
	if (colour == null) {
		skipped++
		once('nocolour', `no usable colour from ${current.mode}`)
		return row
	}

	seen++
	if (message.textColor === colour) return row

	applied++
	once(
		'row',
		`row ${id}: ${hexFor(current, id)} (${current.mode}) from ${current.chats}/${current.applyTo}`,
	)
	if (seen % SUMMARY_EVERY === 0) {
		log(`rows ${seen}: applied ${applied}, skipped ${skipped}`)
	}

	return { ...row, message: { ...message, textColor: colour } }
}

/** A new chat view starts with fresh counts. */
export function resetCounts(): void {
	seen = 0
	applied = 0
	skipped = 0
	logged.clear()
}
