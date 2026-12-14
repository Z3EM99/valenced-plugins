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

interface RowMessage {
	id?: string
	authorId?: string
	guildId?: string
	channelId?: string
	/** The colour the chat view paints the message's text with. */
	textColor?: number | null
	colorString?: string | null
	roleColor?: number | null
}

interface Row {
	type?: number
	message?: RowMessage
}

/** A gradient role is noted once per member, so the log stays readable. */
const noted = new Set<string>()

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

/**
 * Gives a message row the colour of its author's top role. Runs on every row
 * Discord generates, so it copies the message instead of writing to it, and
 * leaves anything it cannot colour exactly as Discord drew it.
 */
export function styleRow(row: Row | undefined, args: unknown): Row | undefined {
	if (!row || row.type !== MESSAGE_ROW) return row
	if (!settings().enabled) return row

	const message = row.message
	if (!message?.authorId) return row

	const guildId = message.guildId ?? guildOfChannel(message.channelId)
	if (!guildId) return row

	const text = roleText(guildId, message.authorId, message)
	if (!text) return row

	if (text.gradient) {
		const key = `${guildId}:${message.authorId}`
		if (!noted.has(key)) {
			noted.add(key)
			log('gradient role: the message takes its primary colour')
		}
	}

	if (message.textColor === text.color) return row
	return { ...row, message: { ...message, textColor: text.color } }
}

/** A new chat view starts with a fresh set of notes. */
export function forgetNoted(): void {
	noted.clear()
}
