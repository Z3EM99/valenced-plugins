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

const SUMMARY_EVERY = 100

/** The routes this build can take, for the log and the page. */
export const variantOf = (): string => {
	const { bubble, text, outside } = settings()
	const routes: string[] = []
	if (outside) routes.push('outside the bubble')
	if (bubble) routes.push('bubble')
	if (text) routes.push('text')
	return routes.join(' and ')
}

interface RowMessage {
	id?: string
	authorId?: string
	guildId?: string
	channelId?: string
	content?: unknown
	embeds?: unknown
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
let applied = 0
let skipped = 0
/** One detail line per route, so a long session still shows what each one did. */
let logged: Record<string, boolean> = {}
const first = (key: string): boolean => {
	if (logged[key]) return false
	logged[key] = true
	return true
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

const hexOf = (color: number): string =>
	`#${(color >>> 0).toString(16).padStart(8, '0').slice(2)}`

/** The words of a content tree, in order, with the markup flattened away. */
function plainText(nodes: unknown[]): string {
	let out = ''
	const walk = (list: unknown[]) => {
		for (const node of list) {
			if (!node || typeof node !== 'object') continue
			const entry = node as Record<string, unknown>
			if (Array.isArray(entry.content)) walk(entry.content)
			else if (typeof entry.content === 'string') out += entry.content
			if (Array.isArray(entry.items)) {
				for (const item of entry.items) {
					if (Array.isArray(item)) walk(item)
				}
			}
		}
	}
	walk(nodes)
	return out
}

/**
 * An embed that carries the message's words, with the colour the embed body is
 * drawn in. It is a view of its own, so a bubble plugin that repaints the
 * message's text view does not reach it. The message's own parsed content goes
 * in as it is, so mentions, emoji and formatting survive the move, and the
 * plain words go in as the raw fallback.
 */
function outsideEmbed(
	message: RowMessage,
	nodes: unknown[],
	text: string,
	color: number,
) {
	return {
		id: `com.z3em99.test:${message.id ?? 'message'}`,
		type: 'rich',
		spoiler: '',
		obscure: '',
		obscureAwaitingScan: '',
		verifyAge: false,
		obscureHideControls: false,
		obscureIsOpaque: false,
		rawDescription: text,
		description: nodes,
		fields: [],
		headerTextColor: color,
		bodyTextColor: color,
	}
}

/**
 * Copies the content tree with the colour on every text node. Discord caches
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

/** Colours a message row: inside the bubble, on the words, or outside both. */
export function styleRow(row: Row | undefined): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row

	const message = row.message
	if (!message?.authorId) return row

	const guildId = message.guildId ?? guildOfChannel(message.channelId)
	if (!guildId) return row

	seen++

	const text = roleText(guildId, message.authorId, message)
	if (text.color == null) {
		skipped++
		if (first('skip')) log(`row ${message.id ?? '?'}: no colour (${text.reason})`)
		return row
	}

	const hex = hexOf(text.color)
	const { bubble, text: onText, outside } = settings()

	let next: RowMessage = message
	let did = false

	if (outside) {
		const nodes = Array.isArray(message.content) ? message.content : []
		const words = plainText(nodes)
		if (words.trim().length === 0) {
			if (first('outside-empty')) {
				log(`row ${message.id ?? '?'}: outside skipped, no words`)
			}
		} else {
			did = true
			const kept = Array.isArray(message.embeds) ? message.embeds : []
			next = {
				...next,
				content: [],
				embeds: [...kept, outsideEmbed(message, nodes, words, text.color)],
			}
			if (first('outside')) {
				log(
					`row ${message.id ?? '?'}: text moved outside the bubble, bodyTextColor ${hex} from ${text.source}`,
				)
			}
		}
	}

	if (onText) {
		did = true
		if (first('text')) log(`row ${message.id ?? '?'}: text ${hex} from ${text.source}`)
		if (next.textColor !== text.color) {
			next = { ...next, textColor: text.color }
		}
	}

	if (bubble) {
		const count: { value: number } = { value: 0 }
		if (Array.isArray(next.content) && next.content.length > 0) {
			const content = paintNodes(
				next.content,
				text.color,
				hex,
				count,
			) as unknown[]
			if (count.value > 0) {
				did = true
				next = { ...next, content }
			}
			if (first('bubble')) {
				log(`row ${message.id ?? '?'}: bubble ${hex} on ${count.value} text node(s)`)
			}
		}
	}

	if (!did) {
		skipped++
		return row
	}

	applied++
	if (seen % SUMMARY_EVERY === 0) {
		log(`rows ${seen}: applied ${applied}, skipped ${skipped}`)
	}

	return next === message ? row : { ...row, message: next }
}

/** A new chat view starts with fresh counts. */
export function resetCounts(): void {
	seen = 0
	applied = 0
	skipped = 0
	logged = {}
}
