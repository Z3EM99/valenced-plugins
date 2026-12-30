/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The author-to-stops map, the same one Role Text Color pushes: author id to the
 * colours the jar draws that author's text with, in order.
 *
 * It is pushed whole whenever it changes, because the jar keeps nothing but the last
 * map it was given.
 */

import { CLEAR_STOPS, SET_STOPS, callNative, describe } from './native.ts'
import { log } from './log.ts'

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

/** The stops held for each author. */
const stopsByAuthor = new Map<string, string[]>()

/** The last map sent, so an unchanged map is never sent twice. */
let pushed = ''

/** Gives one author their stops. */
export function setAuthorStops(authorId: string, stops: string[]): void {
	if (stops.length > 1) stopsByAuthor.set(authorId, stops)
	else stopsByAuthor.delete(authorId)
}

/** Takes an author out of the map. */
export function dropAuthorStops(authorId: string): void {
	stopsByAuthor.delete(authorId)
}

/** How many authors the map holds. */
export function stopsCount(): number {
	return stopsByAuthor.size
}

/** Sends the whole map, or nothing when it has not changed, and writes what happened. */
export function pushStops(): void {
	const payload: Record<string, string[]> = {}
	for (const [authorId, stops] of stopsByAuthor) {
		if (stops.length > 1) payload[authorId] = stops
	}
	const json = JSON.stringify(payload)
	if (json === pushed) return
	pushed = json
	const authors = Object.keys(payload).length
	const colours = Object.values(payload).reduce((sum, stops) => sum + stops.length, 0)
	log(`setStops: ${authors} ${authors === 1 ? 'author' : 'authors'}, ${colours} colours`)
	const result = callNative(SET_STOPS, [json])
	log(
		`setStops: ${SET_STOPS} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
	)
	if (authors > 0) {
		log(`setStops: payload ${json.length > 200 ? `${json.slice(0, 200)}...` : json}`)
	}
}

/** Leaves nothing behind: the map goes, and the jar is told to clear what it holds. */
export function clearStops(): void {
	stopsByAuthor.clear()
	pushed = ''
	const result = callNative(CLEAR_STOPS, [])
	log(
		`clearStops: ${CLEAR_STOPS} ${result.ok ? 'returned' : 'failed:'} ${describe(result.value)}`,
	)
}
