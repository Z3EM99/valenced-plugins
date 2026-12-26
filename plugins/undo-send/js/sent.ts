/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Which message the send action just made.
 *
 * The undo is only honest if the chip holds a real id, so this asks every shape
 * the client has been seen to answer with, and then the message store by nonce.
 * If neither answers, the chip is not shown at all and the log says so: a chip
 * that cannot delete anything is worse than no chip.
 */
import { Stores } from '@valenced/discord/flux'
import { log } from './log'

type Any = Record<string, any>

function asId(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null
}

/** What the send action resolved to, in any of the shapes it has answered with. */
export function idOfSent(value: unknown): string | null {
	const answer = value as Any
	return (
		asId(answer?.id) ??
		asId(answer?.messageId) ??
		asId(answer?.message?.id) ??
		asId(answer?.body?.id) ??
		asId(answer?.body?.messageId) ??
		asId(answer?.body?.message?.id)
	)
}

/**
 * The same message, found in the store by the nonce it was sent with. The send
 * action hands back an optimistic message on some builds, which carries no id
 * until the server answers; the store row is the one that gets the id.
 */
export function idByNonce(channelId: string, nonce: unknown): string | null {
	if (nonce === undefined || nonce === null) return null
	try {
		const store = (Stores as unknown as Record<string, Any>)?.MessageStore
		const messages = store?.getMessages?.(channelId)
		const list: Any[] =
			(Array.isArray(messages?._array) && messages._array) ||
			(typeof messages?.toArray === 'function' && messages.toArray()) ||
			[]
		for (const message of list) {
			if (message?.nonce === nonce && asId(message?.id)) return message.id
		}
	} catch {
		// A store that will not answer is the same as no fallback.
	}
	return null
}

/** The id for a message that just went out, or null when nothing answered. */
export function sentMessageId(
	channelId: string,
	nonce: unknown,
	answer: unknown,
): string | null {
	const direct = idOfSent(answer)
	if (direct) return direct
	const byNonce = idByNonce(channelId, nonce)
	if (byNonce) {
		log('the id came from the message store, not from the send')
		return byNonce
	}
	return null
}
