/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * Landing on a message.
 *
 * A server channel and a DM are not opened the same way: the guild transition
 * needs a server to open, and a DM has none, which is why a DM never opened
 * through it. So a server channel takes the guild transition first, every chat
 * takes the app's own "open this channel, then jump to this message" pair, and
 * the last way out is Discord's own link scheme. Whichever one ran is written to
 * the log, so a build that answers differently says so instead of doing
 * nothing.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { Linking } from 'react-native'
import { log, noteError } from './log'

type Any = Record<string, any>

export interface JumpResult {
	ok: boolean
	/** What did the jumping, for the log. */
	how: string
}

/** How long the chat is given to open before the message is asked for. */
const SETTLE_MS = 450

function moduleWith(name: string): Any | undefined {
	try {
		return lookupModule(withProps(name))[0] as Any | undefined
	} catch (error) {
		noteError(`jump: looking for ${name}`, error)
		return undefined
	}
}

function watch(what: string, result: unknown): void {
	const thenable = result as {
		then?: unknown
		catch?: (fn: (error: unknown) => void) => void
	}
	if (typeof thenable?.then !== 'function' || typeof thenable.catch !== 'function') return
	thenable.catch(error => noteError(`jump: ${what} (later)`, error))
}

/** The app's own "go to this message" call, in the shapes builds give it. */
function jumpCall(): ((channelId: string, messageId: string) => void) | undefined {
	const holder = moduleWith('jumpToMessage')
	const call = holder?.jumpToMessage
	if (typeof call !== 'function') return undefined
	return (channelId: string, messageId: string) => {
		const shapes: unknown[][] = [
			[{ channelId, messageId, flash: false, jumpType: 'INSTANT' }],
			[{ channelId, messageId }],
			[messageId, channelId],
		]
		for (const args of shapes) {
			try {
				watch('jumpToMessage', call(...args))
				return
			} catch {
				// The next shape.
			}
		}
	}
}

/** Opens the chat itself, for a build whose jump needs it open first. */
function openCall(): ((channelId: string) => void) | undefined {
	for (const name of ['transitionToChannel', 'selectChannel', 'openChannel']) {
		const holder = moduleWith(name)
		const call = holder?.[name]
		if (typeof call !== 'function') continue
		return (channelId: string) => {
			try {
				watch(name, call(channelId))
			} catch (error) {
				noteError(`jump: ${name}`, error)
			}
		}
	}
	return undefined
}

/** What this build actually offers, written once so a log says what ran. */
let saidPaths = false

function notePaths(guild: boolean, open: boolean, jump: boolean): void {
	if (saidPaths) return
	saidPaths = true
	log(
		`jump: guild transition ${guild ? 'yes' : 'no'}, channel transition ${
			open ? 'yes' : 'no'
		}, message jump ${jump ? 'yes' : 'no'}`,
	)
}

/** Discord's own link scheme, for a build whose modules are all missing. */
function openByLink(channelId: string, guildId: string | null, messageId: string): boolean {
	const path = guildId
		? `/channels/${guildId}/${channelId}/${messageId}`
		: `/channels/@me/${channelId}/${messageId}`
	try {
		void Linking.openURL(`discord://-${path}`)
		log('opened a message with the discord:// link')
		return true
	} catch (error) {
		noteError('jump: link', error)
		return false
	}
}

/** Opens the chat on that message. Never throws: the caller is a button. */
export function jumpToMessage(
	channelId: string,
	guildId: string | null,
	messageId: string,
): JumpResult {
	const guildHolder = guildId ? moduleWith('transitionToGuild') : undefined
	const guildCall =
		typeof guildHolder?.transitionToGuild === 'function'
			? (guildHolder.transitionToGuild as (...args: unknown[]) => unknown)
			: undefined
	const open = openCall()
	const jump = jumpCall()

	notePaths(Boolean(guildCall), Boolean(open), Boolean(jump))

	// A server channel can be opened by the guild transition, which also loads
	// the messages around the target.
	if (guildCall && guildId) {
		for (const args of [
			[guildId, channelId, messageId],
			[{ guildId, channelId, messageId }],
		]) {
			try {
				watch('transitionToGuild', guildCall(...args))
				log(`opened a server message with transitionToGuild(${args.length} args)`)
				// Some builds open the channel without scrolling to the message.
				if (jump) setTimeout(() => jump(channelId, messageId), SETTLE_MS)
				return { ok: true, how: 'transitionToGuild' }
			} catch {
				// The next shape.
			}
		}
	}

	// A DM has no server to open, so the chat itself is opened first and the
	// message asked for once it is there.
	if (open && jump) {
		open(channelId)
		setTimeout(() => jump(channelId, messageId), SETTLE_MS)
		log('opened a message with the channel transition and the message jump')
		return { ok: true, how: 'channel+jump' }
	}
	if (open) {
		open(channelId)
		log('opened the chat; this build has no jump to a message')
		return { ok: true, how: 'channel' }
	}

	// No module can open it here: Discord's link scheme still knows the way.
	if (openByLink(channelId, guildId, messageId)) return { ok: true, how: 'link' }

	log('nothing could open the message; the chat was not changed')
	return { ok: false, how: 'none' }
}
