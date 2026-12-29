/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Role text colour, ported from his Role Text Color plugin: the chat list builds
 * every message row through RowManager.generate, and the colour of a message's
 * text is one field on the row it builds. Writing that field is the route his own
 * plugin has been using, so it behaves the way he already expects.
 *
 * The row is copied rather than written to, and anything that cannot be coloured
 * is handed back exactly as Discord built it.
 */

import { roleText } from './color'
import type { Settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

export interface RowMessage {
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

export interface Row {
	type?: number
	message?: RowMessage
}

/** The channel's guild, for a row that does not carry one of its own. */
export function guildOfChannel(
	stores: any,
	channelId: string | undefined,
): string | undefined {
	if (!channelId) return undefined
	try {
		const channel = stores?.ChannelStore?.getChannel?.(channelId)
		return channel?.guildId ?? channel?.guild_id ?? undefined
	} catch {
		return undefined
	}
}

/**
 * Gives one message row the colour of its author's top role.
 *
 * Only the role colour is written here. The custom text colour is the jar's, so
 * the two never fight over the same field: with both switched on, the custom
 * colour is the one the jar paints.
 */
export function roleRow(
	row: Row | undefined,
	current: Settings,
	stores: any,
): { row: Row | undefined; outcome: string } {
	if (!row || row.type !== MESSAGE_ROW) return { row, outcome: 'not a message' }

	// One owner for the text colour on a bubbled row: the jar paints the pill and the
	// text on it, because only the jar can pick a colour that stays readable against
	// the pill it just drew. Nothing here writes the field while the bubble is on, so
	// the two halves never fight over it, and his own colour plugin is not undone.
	if (current.bubbleOn !== false) {
		return { row, outcome: 'the bubble paints the text colour' }
	}

	if (!current.textRoleColor || current.textCustomColor) {
		return { row, outcome: 'off' }
	}

	const message = row.message
	if (!message?.authorId) return { row, outcome: 'no author' }

	const guildId = message.guildId ?? guildOfChannel(stores, message.channelId)
	if (!guildId) return { row, outcome: 'not in a server' }

	const text = roleText(guildId, message.authorId, message)
	if (text.color == null) {
		return { row, outcome: text.member ? 'member has no colour' : 'no member record' }
	}
	if (message.textColor === text.color) return { row, outcome: 'already that colour' }

	return {
		row: { ...row, message: { ...message, textColor: text.color } },
		outcome: `coloured from ${text.source}`,
	}
}
