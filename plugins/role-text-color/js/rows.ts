/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { roleText } from './color'
import { log } from './log'
import { settings } from './store'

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
	content?: unknown
	textColor?: number | null
	roleColor?: number | null
	usernameColor?: number | null
	colorString?: string | null
}

interface Row {
	type?: number
	message?: RowMessage
}

/** A gradient role is noted once per member, so the log stays readable. */
const noted = new Set<string>()

let seen = 0
let coloured = 0
let skipped = 0
let detailed = 0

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

const hexOf = (color: number): string =>
	`#${(color >>> 0).toString(16).padStart(8, '0').slice(2)}`

/**
 * Copies the content tree with the colour on every text node. The colour rides
 * on the message's own text this way, which is the form that shows up in the
 * chat, including under a plugin that draws its own bubbles. Discord caches
 * parsed nodes, so nothing is written in place.
 */
function paintNodes(
	nodes: unknown[],
	color: number,
	hex: string,
	count: { value: number },
): unknown[] {
	let changed = false

	const next = nodes.map(node => {
		if (!node || typeof node !== 'object') return node
		let copy: Record<string, unknown> = node as Record<string, unknown>

		const children = copy.content
		if (Array.isArray(children)) {
			const kids = paintNodes(children, color, hex, count)
			if (kids !== children) copy = { ...copy, content: kids }
		}

		const items = copy.items
		if (Array.isArray(items)) {
			let itemsChanged = false
			const nextItems = items.map(item => {
				if (!Array.isArray(item)) return item
				const kids = paintNodes(item, color, hex, count)
				if (kids !== item) itemsChanged = true
				return kids
			})
			if (itemsChanged) copy = { ...copy, items: nextItems }
		}

		const type = copy.type
		const text = copy.content
		if ((type === 'text' || type == null) && typeof text === 'string') {
			if (text.length > 0) {
				count.value++
				copy = { ...copy, colorString: hex, roleColor: color, color }
			}
		}

		if (copy !== node) changed = true
		return copy
	})

	return changed ? next : nodes
}

/**
 * Colours a message row with the author's top role colour. Runs on every row
 * Discord generates, so it copies what it changes and leaves anything it cannot
 * colour exactly as Discord drew it.
 */
export function styleRow(row: Row | undefined): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row
	if (!settings().enabled) return row

	const message = row.message
	if (!message?.authorId) return row

	const guildId = message.guildId ?? guildOfChannel(message.channelId)
	if (!guildId) return row

	seen++

	const text = roleText(guildId, message.authorId, message)
	if (text.color == null) {
		skipped++
		if (detailed < DETAIL_ROWS) {
			detailed++
			log(`row ${message.id ?? '?'}: no colour (${text.reason})`)
		}
		return row
	}

	const hex = hexOf(text.color)
	const count = { value: 0 }
	const content = Array.isArray(message.content)
		? (paintNodes(message.content, text.color, hex, count) as unknown[])
		: message.content

	if (detailed < DETAIL_ROWS) {
		detailed++
		log(
			`row ${message.id ?? '?'}: ${hex} on ${count.value} text node(s), from ${text.source}`,
		)
	}

	if (!Array.isArray(message.content) || count.value === 0) {
		skipped++
		return row
	}

	if (text.gradient) {
		const key = `${guildId}:${message.authorId}`
		if (!noted.has(key)) {
			noted.add(key)
			log('gradient role: the message takes its primary colour')
		}
	}

	coloured++
	if (seen % SUMMARY_EVERY === 0) {
		log(`rows ${seen}: coloured ${coloured}, skipped ${skipped}`)
	}

	return { ...row, message: { ...message, content } }
}

/** A new chat view starts with a fresh set of notes and counts. */
export function forgetNoted(): void {
	noted.clear()
	seen = 0
	coloured = 0
	skipped = 0
	detailed = 0
}
