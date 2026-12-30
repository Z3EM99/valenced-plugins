/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The map the jar matches a row by: message id to the author and the stops to draw
 * that message's text with.
 *
 * Keyed by message id because the jar cannot read an author off a row on this build
 * (its status line says authorFrom=none), and the message is what its row hook hands
 * it. The author goes in each entry too, so a jar that can read either one matches.
 *
 * It is pushed whole as one JSON string whenever it changes, because the jar keeps
 * nothing but the last map it was given.
 */

import { CLEAR_STOPS, SET_STOPS, callNative, describe } from './native.ts'
import { log } from './log.ts'

/** One message the jar can draw. */
export interface MessageStops {
	/** The author's id, for a jar that can read one. */
	author: string
	/** The colours to draw, in order. */
	stops: string[]
}

/**
 * The colours a record keeps, primary then secondary then tertiary, with nulls,
 * values that are not a colour, and repeats left out. Reads either spelling.
 */
export function colourStops(value: any): string[] {
	if (!value || typeof value !== 'object') return []
	const record = value as Record<string, any>
	const pick = (camel: string, snake: string): any => record[camel] ?? record[snake]
	const out: string[] = []
	for (const raw of [
		pick('primaryColor', 'primary_color'),
		pick('secondaryColor', 'secondary_color'),
		pick('tertiaryColor', 'tertiary_color'),
	]) {
		if (typeof raw !== 'string') continue
		const hex = raw.trim().toLowerCase()
		if (!/^#[0-9a-f]{6}$/.test(hex)) continue
		if (!out.includes(hex)) out.push(hex)
	}
	return out
}

/** How many messages the map will hold before the oldest are dropped. */
const MAX_MESSAGES = 500

/** The stops held for each message. */
const byMessage = new Map<string, MessageStops>()

/** The last map sent, so an unchanged map is never sent twice. */
let pushed = ''

/** Records what one message should be drawn with. */
export function setMessageStops(messageId: string, entry: MessageStops): boolean {
	if (!messageId || !entry.author || entry.stops.length === 0) return false
	const before = byMessage.get(messageId)
	if (
		before &&
		before.author === entry.author &&
		before.stops.length === entry.stops.length &&
		before.stops.every((stop, index) => stop === entry.stops[index])
	) {
		return false
	}
	byMessage.delete(messageId)
	byMessage.set(messageId, { author: entry.author, stops: entry.stops.slice() })
	while (byMessage.size > MAX_MESSAGES) {
		const oldest = byMessage.keys().next()
		if (oldest.done) break
		byMessage.delete(oldest.value)
	}
	return true
}

/** How many messages the map holds. */
export function messageStopsCount(): number {
	return byMessage.size
}

/** The map as it would be sent. */
export function stopsPayload(): Record<string, MessageStops> {
	const payload: Record<string, MessageStops> = {}
	for (const [messageId, entry] of byMessage) {
		if (entry.stops.length > 0) payload[messageId] = entry
	}
	return payload
}

/** How long a burst of rows is gathered before the map goes out. */
const PUSH_DELAY_MS = 300

/** A push already waiting, so a screenful of rows is one push and not fifty. */
let waiting: any = null

/**
 * Sends the map soon. Every row that changes it asks for this, and a burst of rows
 * becomes one push, because the log has to stay readable enough to answer the
 * question this plugin exists for.
 */
export function schedulePush(): void {
	if (waiting != null) return
	try {
		waiting = setTimeout(() => {
			waiting = null
			pushStops()
		}, PUSH_DELAY_MS)
	} catch {
		pushStops()
	}
}

/**
 * Sends the whole map, or nothing when it has not changed, and writes what happened.
 * `detail` adds the payload itself, which is for the probe row, not for every push.
 */
export function pushStops(detail = false): void {
	const payload = stopsPayload()
	const json = JSON.stringify(payload)
	if (json !== pushed) {
		pushed = json
		const messages = Object.keys(payload).length
		let colours = 0
		for (const entry of Object.values(payload)) colours += entry.stops.length
		log(`setStops: ${messages} ${messages === 1 ? 'message' : 'messages'}, ${colours} colours`)
		const result = callNative(SET_STOPS, [json])
		log(
			`setStops: ${SET_STOPS} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
		)
	}
	// The probe row asks for this every time it is tapped, so the map is in the log
	// even when nothing has changed since the last push.
	if (detail) {
		log(`setStops: payload ${json.length > 240 ? `${json.slice(0, 240)}...` : json}`)
	}
}

/** Leaves nothing behind: the map goes, and the jar is told to clear what it holds. */
export function clearStops(): void {
	if (waiting != null) {
		try {
			clearTimeout(waiting)
		} catch {
			// Nothing to cancel.
		}
		waiting = null
	}
	byMessage.clear()
	pushed = ''
	const result = callNative(CLEAR_STOPS, [])
	log(
		`clearStops: ${CLEAR_STOPS} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
	)
}
