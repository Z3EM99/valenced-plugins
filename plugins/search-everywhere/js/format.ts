/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * Turning a message into a line: the text around the match, the match itself
 * picked out, the time in the shape the app shows times in, and the little
 * badge that stands for the server.
 */

/** One run of text, marked when it is part of what he searched for. */
export interface Piece {
	text: string
	hit: boolean
}

/** Everything on one line, the way a result row has to show it. */
export function collapse(text: string): string {
	return text.replace(/\s+/g, ' ').trim()
}

/** The words of a query, in order, without the empty ones. */
export function terms(query: string): string[] {
	return query
		.trim()
		.split(/\s+/)
		.filter(word => word.length > 0)
}

/**
 * The text with every place the query appears marked, so the row can show what
 * matched instead of leaving him to find it. Matching is case-insensitive and
 * follows the same rule Discord's search uses for a plain word: the word has to
 * be there, not the whole query as one run.
 */
export function splitHighlight(text: string, query: string): Piece[] {
	const source = collapse(text)
	const words = terms(query)
	if (!source || words.length === 0) return [{ text: source, hit: false }]

	const lower = source.toLowerCase()
	const spans: Array<[number, number]> = []
	for (const word of words) {
		const needle = word.toLowerCase()
		let from = 0
		while (from <= lower.length - needle.length) {
			const at = lower.indexOf(needle, from)
			if (at < 0) break
			spans.push([at, at + needle.length])
			from = at + needle.length
		}
	}
	if (spans.length === 0) return [{ text: source, hit: false }]

	spans.sort((a, b) => a[0] - b[0])
	const merged: Array<[number, number]> = []
	for (const span of spans) {
		const last = merged[merged.length - 1]
		if (last && span[0] <= last[1]) {
			last[1] = Math.max(last[1], span[1])
		} else {
			merged.push([span[0], span[1]])
		}
	}

	const pieces: Piece[] = []
	let at = 0
	for (const [start, end] of merged.slice(0, 40)) {
		if (start > at) pieces.push({ text: source.slice(at, start), hit: false })
		pieces.push({ text: source.slice(start, end), hit: true })
		at = end
	}
	if (at < source.length) pieces.push({ text: source.slice(at), hit: false })
	return pieces
}

/**
 * The part of a long message worth showing: a window that starts a little
 * before the first match, so the words he searched for are on the row rather
 * than off its right edge.
 */
export function snippet(text: string, query: string, max = 160): string {
	const source = collapse(text)
	if (source.length <= max) return source

	const lower = source.toLowerCase()
	let first = -1
	for (const word of terms(query)) {
		const at = lower.indexOf(word.toLowerCase())
		if (at >= 0 && (first < 0 || at < first)) first = at
	}

	const lead = first > 40 ? 40 : 0
	const start = first > 0 ? Math.max(0, first - lead) : 0
	const cut = source.slice(start, start + max)
	return `${start > 0 ? '…' : ''}${cut.trimEnd()}${start + max < source.length ? '…' : ''}`
}

const MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec',
]

function clock(date: Date): string {
	const hours = date.getHours()
	const minutes = date.getMinutes()
	const shown = hours % 12 === 0 ? 12 : hours % 12
	return `${shown}:${minutes < 10 ? '0' : ''}${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}

/** Today shows the time, this year shows the day, older shows the year too. */
export function timeLabel(ms: number, now = Date.now()): string {
	if (!Number.isFinite(ms) || ms <= 0) return ''
	const date = new Date(ms)
	const today = new Date(now)
	const sameDay =
		date.getFullYear() === today.getFullYear() &&
		date.getMonth() === today.getMonth() &&
		date.getDate() === today.getDate()
	if (sameDay) return clock(date)

	const day = `${MONTHS[date.getMonth()]} ${date.getDate()}`
	return date.getFullYear() === today.getFullYear()
		? day
		: `${day}, ${date.getFullYear()}`
}

/** The one or two letters on a result's badge. */
export function initials(name: string): string {
	const words = collapse(name)
		.split(' ')
		.filter(word => word.length > 0)
	if (words.length === 0) return '#'
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
	return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

/** The badge colours: one of six, chosen by the id so it never changes. */
const BADGES = ['#5865f2', '#3ba55d', '#faa61a', '#eb459e', '#00a8fc', '#ed4245']

export function badgeColor(id: string): string {
	let hash = 0
	for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
	return BADGES[hash % BADGES.length]
}

/** What a message without words shows instead of an empty row. */
export function contentOf(raw: {
	content?: unknown
	attachments?: unknown
	sticker_items?: unknown
	embeds?: unknown
}): string {
	const text = typeof raw.content === 'string' ? raw.content.trim() : ''
	if (text) return text
	if (Array.isArray(raw.attachments) && raw.attachments.length > 0) return '[attachment]'
	if (Array.isArray(raw.sticker_items) && raw.sticker_items.length > 0) return '[sticker]'
	if (Array.isArray(raw.embeds) && raw.embeds.length > 0) return '[embed]'
	return '[message]'
}
