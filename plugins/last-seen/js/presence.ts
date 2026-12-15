/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { log } from './log'
import { settings, update } from './store'

/** Discord calls an available person one of these. */
const AVAILABLE = new Set(['online', 'idle', 'dnd'])
/** Two writes a second are plenty; presence events come in bursts. */
const WRITE_GAP = 5_000
const MAX_PEOPLE = 800

type PresenceStore = {
	getStatus?(userId: string): string | undefined
}

const stores = () => Stores as unknown as Record<string, any>

/** What Discord says about someone right now, straight from its own store. */
export function statusOf(userId: string | undefined): string {
	if (!userId) return 'offline'
	try {
		const store = stores().PresenceStore as PresenceStore | undefined
		return store?.getStatus?.(userId) ?? 'offline'
	} catch {
		return 'offline'
	}
}

/** Available now, which is the only thing shown live; everything else reads from the record. */
export function isAvailable(userId: string | undefined): boolean {
	return AVAILABLE.has(statusOf(userId))
}

function prune(history: Record<string, number>): Record<string, number> {
	const current = settings()
	const cutoff = Date.now() - Math.max(1, current.days) * 86_400_000
	const kept = Object.entries(history).filter(([, at]) => at >= cutoff)
	if (kept.length <= MAX_PEOPLE) return Object.fromEntries(kept)
	kept.sort((a, b) => b[1] - a[1])
	return Object.fromEntries(kept.slice(0, MAX_PEOPLE))
}

let lastWrite = 0

/** Remembers the last moment this phone saw someone available. */
export function remember(userId: string, at = Date.now()): void {
	if (!userId) return
	const current = settings()
	if (current.history[userId] && at - current.history[userId] < WRITE_GAP) return
	update({ history: prune({ ...current.history, [userId]: at }) })
}

/** The recorded moment, or nothing when this phone never saw them available. */
export function recorded(userId: string | undefined): number | undefined {
	if (!userId) return undefined
	return settings().history[userId]
}

export function clearHistory(): void {
	update({ history: {} })
	log('history cleared')
}

/** People this phone has seen available since it started, so going offline counts. */
const wasAvailable = new Set<string>()

function readStatus(entry: any): { id?: string; status?: string } {
	return {
		id: entry?.user?.id ?? entry?.userId ?? entry?.user_id,
		status: entry?.status ?? entry?.clientStatus ?? undefined,
	}
}

function handle(entries: any[]): void {
	for (const entry of entries) {
		const { id, status } = readStatus(entry)
		if (!id) continue
		const available = AVAILABLE.has(String(status ?? 'offline'))
		if (available) {
			wasAvailable.add(id)
			remember(id)
			continue
		}
		// Going offline is the moment we last saw them; a person this phone never
		// saw available stays without a record rather than borrowing one.
		if (wasAvailable.has(id)) {
			wasAvailable.delete(id)
			remember(id)
		}
	}
}

/** Follows the presence events Discord already sends this phone. */
export function startTracking(cleanup: (fn: () => unknown) => unknown): void {
	try {
		cleanup(
			onFluxEventDispatched('PRESENCE_UPDATES', (payload: any) => {
				try {
					handle(Array.isArray(payload?.updates) ? payload.updates : [])
				} catch {
					// One bad payload must not stop the rest.
				}
				return payload
			}),
		)
		cleanup(
			onFluxEventDispatched('PRESENCES_REPLACE', (payload: any) => {
				try {
					handle(Array.isArray(payload?.presences) ? payload.presences : [])
				} catch {
					// Same.
				}
				return payload
			}),
		)
		log('following presence')
	} catch (error) {
		log(`presence events failed: ${String(error)}`)
	}
}

/** The label for a person: available now, or when they were last seen. */
export function lineFor(
	userId: string | undefined,
	format: (ms: number) => string,
	onlineText: string,
): string | undefined {
	if (isAvailable(userId)) return onlineText
	const at = recorded(userId)
	return at ? format(at) : undefined
}
