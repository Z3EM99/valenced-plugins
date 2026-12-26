/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { roleText } from './color'
import { log } from './log'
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

/** A gradient role is noted once per member, so the log stays readable. */
const noted = new Set<string>()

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
		if (text.member) noColour++
		else noMember++
		if (seen % SUMMARY_EVERY === 0) {
			log(
				`rows ${seen}: coloured ${coloured}, no member ${noMember}, no colour ${noColour}`,
			)
		}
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
		log(
			`rows ${seen}: coloured ${coloured}, no member ${noMember}, no colour ${noColour}`,
		)
	}

	if (message.textColor === text.color) return row
	return { ...row, message: { ...message, textColor: text.color } }
}

/** A new chat view starts with a fresh set of notes. */
export function forgetNoted(): void {
	noted.clear()
	seen = 0
	coloured = 0
	noMember = 0
	noColour = 0
	blocked = 0
	detailed = 0
	saidNoTextField = false
}
