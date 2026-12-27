/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Who has the answer screen open. Two places can open it: the sparkle in a chat
 * and the row above the DM list, and only one of them may draw it, or the two
 * would stack on top of each other.
 */

export type Owner = 'composer' | 'dm'

let owner: Owner | null = null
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

export function openFrom(next: Owner): void {
	owner = next
	notify()
}

export function closeFrom(next: Owner): void {
	if (owner !== next) return
	owner = null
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
