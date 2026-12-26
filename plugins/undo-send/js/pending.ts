/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The message that is being held.
 *
 * Nothing leaves while it is here. A send is caught on its way out and kept
 * for the window; when the window runs out it goes, and if he taps Undo in time
 * it never goes at all. One message at a time: a second send releases the first
 * immediately rather than quietly dropping it.
 */
import { log } from './log'

export interface Hold {
	/** The chat the message is going to. */
	channelId: string
	/** What it says, so Undo can put it back in the composer. */
	text: string
	/** What the chip shows while it waits: the text, or what is attached. */
	preview: string
	/** How long it is held, so the chip can count it down. */
	windowMs: number
	/** Let it go: this is what actually sends it. */
	release: () => void
	/** Take it back: the message never leaves and the text returns. */
	restore: () => void
}

let current: Hold | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {
			// A redraw that throws is not a failed send.
		}
	}
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function pending(): Hold | null {
	return current
}

function stop(): void {
	if (timer !== null) {
		clearTimeout(timer)
		timer = null
	}
}

/** Catch a send and keep it for `windowMs`. */
export function hold(next: Hold): void {
	stop()
	const previous = current
	current = next
	emit()
	if (previous) {
		// A second send must not swallow the first: the older message goes now.
		log('a newer message arrived, so the one before it went straight out')
		try {
			previous.release()
		} catch {
			// Its own failure path reports it.
		}
	}
	timer = setTimeout(() => {
		timer = null
		if (current !== next) return
		current = null
		emit()
		log(`the ${Math.round(next.windowMs / 1000)}s window ended, sending`)
		try {
			next.release()
		} catch {
			// Its own failure path reports it.
		}
	}, next.windowMs)
}

/** Undo, if there is anything to undo. */
export function takeBack(): boolean {
	const held = current
	if (!held) return false
	stop()
	current = null
	emit()
	log('taken back before it went')
	try {
		held.restore()
	} catch {
		// The restore path logs its own failures.
	}
	return true
}

export function clear(): void {
	stop()
	if (!current) return
	current = null
	emit()
}
