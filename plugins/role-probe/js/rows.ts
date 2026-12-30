/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Every message row the chat list draws, as the jar needs it: the message id, its
 * author, and the colours the row itself carries.
 *
 * Role Probe patched nothing until now. It does here, and only to watch: the row is
 * returned exactly as it was given, nothing on it is changed.
 */

import { Stores, getModules, instead, withName } from './runtime.ts'
import { log } from './log.ts'
import { colourStops, messageStopsCount, schedulePush, setMessageStops } from './stops.ts'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

/** Counts, so the log says how much of the screen made it into the map. */
let seen = 0
let held = 0
let noColours = 0

/** The guild of a channel, for a row that does not name one. */
function guildOfChannel(channelId: string | undefined): string {
	if (!channelId) return ''
	try {
		const channel = (Stores as any)?.ChannelStore?.getChannel?.(channelId)
		const id = channel?.guildId ?? channel?.guild_id ?? ''
		return typeof id === 'string' ? id : ''
	} catch {
		return ''
	}
}

/** The member's colours, for a row that carries none of its own. */
function memberColours(guildId: string, authorId: string): string[] {
	if (!guildId || !authorId) return []
	try {
		const member = (Stores as any)?.GuildMemberStore?.getMember?.(guildId, authorId)
		return colourStops(member?.colorStrings)
	} catch {
		return []
	}
}

/** Takes one row's message into the map. */
export function collectRow(row: any): void {
	if (!row || row.type !== MESSAGE_ROW) return
	const message = row.message
	if (!message) return
	const messageId = String(message.id ?? '')
	const authorId = String(message.authorId ?? '')
	if (!messageId || !authorId) return

	seen += 1
	let stops = colourStops(message.roleColors)
	if (stops.length === 0) stops = colourStops(message.colorStrings)
	if (stops.length === 0) {
		const guildId = String(message.guildId ?? guildOfChannel(message.channelId) ?? '')
		stops = memberColours(guildId, authorId)
	}
	if (stops.length === 0) {
		noColours += 1
		if (noColours === 1) {
			log(`rows: a row with no colours to read (message ${messageId})`)
		}
		return
	}

	if (setMessageStops(messageId, { author: authorId, stops })) {
		held += 1
		schedulePush()
	}
}

/** A line for the log, so the probe row can say what the screen gave it. */
export function rowsSummary(): string {
	return `rows seen ${seen}, with colours ${held}, no colours ${noColours}, in the map ${messageStopsCount()}`
}

/** Starts watching the chat list. Returns what stops it again. */
export function watchRows(): () => void {
	let stop: (() => void) | null = null
	try {
		getModules(withName('RowManager'), (RowManager: any) => {
			const prototype = RowManager?.prototype
			if (!prototype || typeof prototype.generate !== 'function') {
				log('rows: RowManager.generate is missing, so no row can be read')
				return
			}
			stop = instead(prototype, 'generate', function (
				this: unknown,
				args: any[],
				original: (...params: any[]) => any,
			) {
				const row = original.apply(this, args)
				try {
					collectRow(row)
				} catch {
					// A row that cannot be read is left exactly as it is.
				}
				return row
			})
			log('rows: watching the chat list for the jar')
		})
	} catch (error) {
		log(`rows: could not watch the chat list: ${(error as any)?.message ?? error}`)
	}
	return () => {
		try {
			stop?.()
		} catch {
			// Nothing left to undo.
		}
	}
}
