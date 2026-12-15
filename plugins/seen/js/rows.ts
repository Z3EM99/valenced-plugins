/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { log } from './log'
import { reportRead } from './net'
import { alreadyReported, markReported, seenAt } from './receipts'
import { settings } from './store'

/** The row type that carries a rendered message. */
const MESSAGE_ROW = 1
/** A DM and a group DM are the only places this makes sense. */
const DM_TYPES = new Set([1, 3])
/** An old message is never reported: opening a chat must not send a hundred receipts. */
const RECENT = 24 * 60 * 60 * 1000

const SENT_COLOUR = '#949ba4'
const SEEN_COLOUR = '#3ba55d'

interface RowMessage {
	id?: string
	authorId?: string
	channelId?: string
	channel_id?: string
	content?: unknown
	timestamp?: unknown
	author?: { id?: string; bot?: boolean }
}

interface Row {
	type?: number
	message?: RowMessage
}

const stores = () => Stores as unknown as Record<string, any>

function myId(): string | undefined {
	try {
		return stores().UserStore?.getCurrentUser?.()?.id
	} catch {
		return undefined
	}
}

function channelOf(channelId: string | undefined): any {
	if (!channelId) return undefined
	try {
		return stores().ChannelStore?.getChannel?.(channelId)
	} catch {
		return undefined
	}
}

function messagesOf(channelId: string): any[] {
	try {
		const list = stores().MessageStore?.getMessages?.(channelId)
		if (Array.isArray(list?._array)) return list._array
		if (typeof list?.toArray === 'function') return list.toArray()
		if (Array.isArray(list)) return list
	} catch {
		// The store may not be ready yet.
	}
	return []
}

/** The newest message of yours in a channel, cached for a moment because every row asks. */
const newest = new Map<string, { at: number; id: string | undefined }>()

function newestMine(channelId: string, me: string): string | undefined {
	const hit = newest.get(channelId)
	const now = Date.now()
	if (hit && now - hit.at < 2000) return hit.id

	let id: string | undefined
	const list = messagesOf(channelId)
	for (let index = list.length - 1; index >= 0; index--) {
		const message = list[index]
		const author = message?.authorId ?? message?.author?.id
		if (author === me && message?.id) {
			id = message.id
			break
		}
	}
	newest.set(channelId, { at: now, id })
	return id
}

function when(value: unknown): number {
	if (value instanceof Date) return value.getTime()
	if (typeof value === 'number') return value
	if (typeof value === 'string') {
		const parsed = Date.parse(value)
		return Number.isNaN(parsed) ? 0 : parsed
	}
	return 0
}

function clock(ms: number): string {
	try {
		return new Date(ms).toLocaleTimeString(undefined, {
			hour: 'numeric',
			minute: '2-digit',
		})
	} catch {
		return ''
	}
}

/** A text node, with the colour Discord's row paints if it takes one. */
function text(content: string, colour?: string): Record<string, unknown> {
	return colour
		? { type: 'text', content, colorString: colour, color: colour }
		: { type: 'text', content }
}

/** The newest message already reported in a channel, so a chat only says "read up to here" once. */
const reportedUpTo = new Map<string, string>()

/** Snowflakes sort by length first, then by text. */
export function laterThan(a: string, b: string | undefined): boolean {
	if (!b) return true
	if (a.length !== b.length) return a.length > b.length
	return a > b
}

/** Tells the other side a message was read, once per message. */
function tellSender(
	message: RowMessage,
	channelId: string,
	authorId: string,
	me: string,
): void {
	const current = settings()
	if (!current.reportReads) return
	if (message.author?.bot) return
	const id = message.id
	if (!id || alreadyReported(id)) return

	const sent = when(message.timestamp)
	if (sent > 0 && Date.now() - sent > RECENT) return

	// Reading a chat reads everything above the newest message, so one receipt
	// for the newest is enough; the other side marks the older ones from it.
	if (!laterThan(id, reportedUpTo.get(channelId))) return
	reportedUpTo.set(channelId, id)

	markReported(id)
	void reportRead(authorId, {
		messageId: id,
		readerId: me,
		channelId,
		at: Date.now(),
	})
		.then(() => log(`reported ${id} to ${authorId}`))
		.catch(() => log(`could not report ${id}`))
}

/**
 * Adds the receipt line to your own messages in a DM. The line is a copy on the
 * row, never on the stored message, so it is drawn on this phone only.
 */
export function styleRow(row: Row | undefined): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row
	const message = row.message
	if (!message?.id) return row

	const channelId = message.channelId ?? message.channel_id
	const channel = channelOf(channelId)
	if (!channel || !DM_TYPES.has(Number(channel.type))) return row

	const me = myId()
	if (!me) return row
	const authorId = message.authorId ?? message.author?.id
	if (!authorId) return row

	if (authorId !== me) {
		tellSender(message, String(channelId), authorId, me)
		return row
	}

	const current = settings()
	if (!current.enabled) return row
	if (!current.everyMessage && newestMine(String(channelId), me) !== message.id) {
		return row
	}

	const read = seenAt(message.id)
	const label = read ? 'Seen' : 'Sent'
	const line =
		read && current.showTime ? `\n${label} ${clock(read)}` : `\n${label}`
	const body = Array.isArray(message.content) ? message.content : []

	return {
		...row,
		message: {
			...message,
			content: [...body, text(line, read ? SEEN_COLOUR : SENT_COLOUR)],
		},
	}
}

/** Forgets the cached newest message, after a message is sent. */
export function forgetNewest(): void {
	newest.clear()
	reportedUpTo.clear()
}
