/*
 * Part of Search Everywhere, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Landing on a message.
 *
 * The app's own channel transitions are used, the same ones a tap on a message
 * link uses, so Discord loads the messages around the target and scrolls to it.
 * Which of them this build has is not documented anywhere the plugin can read,
 * so each is tried in turn and the one that worked is written to the log.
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

/** The transitions worth asking for, in the order that puts the message first. */
const TRANSITIONS = [
	'transitionToGuild',
	'transitionToChannel',
	'selectChannel',
	'navigateToChannel',
	'openChannel',
	'jumpToMessage',
]

function moduleWith(name: string): Any | undefined {
	try {
		return lookupModule(withProps(name))[0] as Any | undefined
	} catch (error) {
		noteError(`jump: looking for ${name}`, error)
		return undefined
	}
}

/** The arguments Discord's own calls take, most specific first. */
function argumentsFor(name: string, channelId: string, guildId: string | null, messageId: string): unknown[][] {
	const target = { channelId, messageId, guildId }
	if (name === 'transitionToGuild' && guildId) {
		return [[guildId, channelId, messageId], [target]]
	}
	if (name === 'jumpToMessage') {
		return [[messageId, channelId], [target]]
	}
	if (name === 'transitionToChannel') {
		return [[channelId, messageId], [target], [{ channelId, messageId }]]
	}
	// The channel pickers are the ones most likely to take a single options
	// object, so the object goes first for them.
	return [[target], [channelId, messageId], [{ channelId, messageId }]]
}

/** A call that answers with a promise is watched, so a late refusal reaches the log. */
function watch(name: string, result: unknown): void {
	const thenable = result as { then?: unknown; catch?: (fn: (error: unknown) => void) => void }
	if (typeof thenable?.then !== 'function' || typeof thenable.catch !== 'function') return
	thenable.catch(error => noteError(`jump: ${name} (later)`, error))
}

/** Opens the chat on that message. Never throws: the caller is a button. */
export function jumpToMessage(
	channelId: string,
	guildId: string | null,
	messageId: string,
): JumpResult {
	for (const name of TRANSITIONS) {
		const holder = moduleWith(name)
		const call = holder?.[name]
		if (typeof call !== 'function') continue

		for (const args of argumentsFor(name, channelId, guildId, messageId)) {
			try {
				const result = call(...args)
				watch(name, result)
				log(`jumped with ${name}(${args.map(typeOf).join(', ')})`)
				return { ok: true, how: name }
			} catch (error) {
				noteError(`jump: ${name}`, error)
			}
		}
	}

	// Nothing in the app answered. Discord's own link scheme still knows how to
	// open a message, so the chat at least opens on the right day.
	const path = guildId
		? `/channels/${guildId}/${channelId}/${messageId}`
		: `/channels/@me/${channelId}/${messageId}`
	try {
		void Linking.openURL(`discord://-${path}`)
		log(`jumped with the discord:// link for ${messageId}`)
		return { ok: true, how: 'link' }
	} catch (error) {
		noteError('jump: link', error)
	}

	log('nothing could open the message; the chat was not changed')
	return { ok: false, how: 'none' }
}

function typeOf(value: unknown): string {
	if (value === null) return 'null'
	if (Array.isArray(value)) return 'array'
	return typeof value
}
