/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { settings, update } from './store'

/** Old ids are dropped so the file cannot grow without end. */
const KEEP = 500

function prune(map: Record<string, number>): Record<string, number> {
	const entries = Object.entries(map)
	if (entries.length <= KEEP) return map
	entries.sort((a, b) => b[1] - a[1])
	return Object.fromEntries(entries.slice(0, KEEP))
}

/** A message of yours was read: remember when. */
export function markSeen(messageId: string, at: number): void {
	const current = settings()
	if (current.receipts[messageId]) return
	update({ receipts: prune({ ...current.receipts, [messageId]: at }) })
}

export function seenAt(messageId: string): number | undefined {
	return settings().receipts[messageId]
}

/** This phone already told the other side it read that message. */
export function alreadyReported(messageId: string): boolean {
	return Boolean(settings().reported[messageId])
}

export function markReported(messageId: string): void {
	const current = settings()
	if (current.reported[messageId]) return
	update({
		reported: prune({ ...current.reported, [messageId]: Date.now() }),
	})
}
