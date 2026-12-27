/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Who has the answer screen open. Two places can open it: the sparkle in a chat
 * and the row above the DM list, and only one of them may draw it, or the two
 * would stack on top of each other.
 */

import type { Seed } from './chat'

export type Owner = 'composer' | 'dm'

let owner: Owner | null = null
let seed: Seed | null = null
const listeners = new Set<() => void>()

function notify(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {
			// One listener failing must not stop the other.
		}
	}
}

export function openFrom(next: Owner, nextSeed?: Seed): void {
	owner = next
	seed = nextSeed ?? null
	notify()
}

/** What the chat was opened with, for the host that draws it. */
export function seedFor(next: Owner): Seed | null {
	return owner === next ? seed : null
}

export function closeFrom(next: Owner): void {
	if (owner !== next) return
	owner = null
	seed = null
	notify()
}

export function isOpenFor(next: Owner): boolean {
	return owner === next
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
