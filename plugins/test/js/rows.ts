/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { roleText } from './color'
import { log } from './log'
import { settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

const DETAIL_ROWS = 3
const SUMMARY_EVERY = 100

/**
 * The variant this build tries. 1.0.0 puts the colour on the message's text
 * nodes instead of on the row, so the colour becomes part of the drawn text
 * rather than the view's own colour, which is what a bubble plugin overwrites.
 */
export const VARIANT =
	'colorString on text nodes only (roleColor and color dropped)'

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

let seen = 0
let painted = 0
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
 * Copies the content tree with the colour on every text node. Discord caches
 * parsed nodes, so nothing is written in place; only a changed tree is returned.
 */
function paintNodes(
	nodes: unknown[],
	color: number,
	hex: string,
	count: { value: number; keys?: string },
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
				if (count.value === 1 && !count.keys) {
					// What this build's own text nodes carry, so the log shows the real
					// field names instead of the ones this plugin guessed.
					count.keys = Object.keys(copy).join(',')
				}
				copy = { ...copy, colorString: hex }
			}
		}

		if (copy !== node) changed = true
		return copy
	})

	return changed ? next : nodes
}

/**
 * Colours a message row's text nodes with the author's top role colour, so the
 * colour travels inside the text itself.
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
	const count: { value: number; keys?: string } = { value: 0 }
	const content = Array.isArray(message.content)
		? (paintNodes(message.content, text.color, hex, count) as unknown[])
		: message.content

	if (detailed < DETAIL_ROWS) {
		detailed++
		log(
			`row ${message.id ?? '?'}: ${hex} on ${count.value} text node(s), from ${text.source}`,
		)
		log(`row ${message.id ?? '?'}: text node fields: ${count.keys ?? 'none'}`)
	}

	if (!Array.isArray(message.content) || count.value === 0) {
		skipped++
		return row
	}

	painted++
	if (seen % SUMMARY_EVERY === 0) {
		log(`rows ${seen}: painted ${painted}, skipped ${skipped}`)
	}

	return { ...row, message: { ...message, content } }
}

/** A new chat view starts with fresh counts. */
export function resetCounts(): void {
	seen = 0
	painted = 0
	skipped = 0
	detailed = 0
}
