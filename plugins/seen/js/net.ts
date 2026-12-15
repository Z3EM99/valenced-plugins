/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/**
 * The receipt channel. ntfy.sh is a free public relay: no account, no key, and
 * a topic keeps what was published to it for about twelve hours. A topic per
 * person is enough, because a topic name is all the other phone needs.
 */
const RELAY = 'https://ntfy.sh'
const TOPIC_PREFIX = 'z3seen-'

/** The topic that carries receipts for one person's messages. */
export const topicFor = (userId: string): string => `${TOPIC_PREFIX}${userId}`

export interface Receipt {
	messageId: string
	readerId: string
	channelId: string
	at: number
}

/** Tells the sender's phone that their message was read. */
export async function reportRead(
	senderId: string,
	receipt: Receipt,
): Promise<boolean> {
	const response = await fetch(`${RELAY}/${topicFor(senderId)}`, {
		method: 'POST',
		headers: { 'Content-Type': 'text/plain' },
		body: JSON.stringify({
			m: receipt.messageId,
			r: receipt.readerId,
			c: receipt.channelId,
		}),
	})
	return response.ok
}

export interface Poll {
	receipts: Receipt[]
	/** The second to ask from next time. */
	until: number
}

/**
 * Reads what is waiting on one person's topic. `since` is a unix second, so the
 * relay answers with everything newer and returns at once instead of holding
 * the connection open.
 */
export async function fetchReceipts(
	userId: string,
	since: number,
): Promise<Poll> {
	const response = await fetch(
		`${RELAY}/${topicFor(userId)}/json?poll=1&since=${since}`,
	)
	if (!response.ok) throw new Error(`relay answered ${response.status}`)

	const text = await response.text()
	const receipts: Receipt[] = []
	let until = since

	for (const line of text.split('\n')) {
		const trimmed = line.trim()
		if (!trimmed) continue
		let event: { id?: string; time?: number; event?: string; message?: string }
		try {
			event = JSON.parse(trimmed)
		} catch {
			continue
		}
		if (event?.event !== 'message') continue
		if (typeof event.time === 'number' && event.time > until) {
			until = event.time
		}
		let body: { m?: string; r?: string; c?: string }
		try {
			body = JSON.parse(String(event.message ?? ''))
		} catch {
			continue
		}
		if (!body?.m || !body?.c) continue
		receipts.push({
			messageId: body.m,
			readerId: String(body.r ?? ''),
			channelId: body.c,
			at: (event.time ?? Math.floor(Date.now() / 1000)) * 1000,
		})
	}

	return { receipts, until }
}
