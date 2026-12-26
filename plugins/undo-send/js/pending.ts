/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The messages that are being held.
 *
 * Nothing leaves while a message is here. A send is caught on its way out and
 * kept for the window; when the window runs out it goes, and if he taps Undo in
 * time it never goes at all.
 *
 * More than one message can wait at once. Each one keeps its own window, its own
 * Undo and its own line on the screen, and they leave in the order they were
 * written: a message whose window has run out waits for the one written before
 * it rather than overtaking it in the chat. A later send never shortens, restarts
 * or cancels an earlier one.
 */
import { log } from './log'

export interface Hold {
	/** Which message this is, so a chip's Undo reaches only its own message. */
	id: string
	/** The chat the message is going to. */
	channelId: string
	/** What it says, so Undo can put it back in the composer. */
	text: string
	/** What the chip shows while it waits: the text, or what is attached. */
	preview: string
	/** How long it is held, so the chip can count it down. */
	windowMs: number
	/** When the window started, so a redraw never restarts the count. */
	startedAt: number
	/** Let it go: this is what actually sends it. */
	release: () => void
	/** Take it back: the message never leaves and the text returns. */
	restore: () => void
}

/** A hold as it arrives; the queue gives it its id and its start time. */
export type NewHold = Omit<Hold, 'id' | 'startedAt'>

/** The most messages that may wait at once. */
export const MAX_HELD = 15

/** Oldest first: the order they were written is the order they go out in. */
let queue: Hold[] = []
let counter = 0
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** Messages whose window has ended and that are waiting their turn to go. */
const ready = new Set<string>()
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

/** Every message waiting right now, oldest first. */
export function pending(): Hold[] {
	return queue.slice()
}

function stop(id: string): void {
	const timer = timers.get(id)
	if (timer !== undefined) {
		clearTimeout(timer)
		timers.delete(id)
	}
}

/**
 * Lets go of every message at the front of the queue whose window has ended,
 * and stops at the first one still waiting. That is what keeps the chat in the
 * order he wrote in.
 */
function drain(): void {
	let changed = false
	while (queue.length > 0) {
		const head = queue[0]
		if (!ready.has(head.id)) break
		queue = queue.slice(1)
		ready.delete(head.id)
		stop(head.id)
		changed = true
		log(`the ${Math.round(head.windowMs / 1000)}s window ended, sending`)
		try {
			head.release()
		} catch {
			// Its own failure path reports it.
		}
	}
	if (changed) emit()
}

/** Catch a send and keep it for `windowMs`. */
export function hold(next: NewHold): Hold {
	counter += 1
	const held: Hold = {
		...next,
		id: `hold-${counter}`,
		startedAt: Date.now(),
	}
	queue = [...queue, held]
	// A full stack makes room the way it sends: the message at the front, the one
	// that has waited longest, goes now instead of a sixteenth card appearing.
	while (queue.length > MAX_HELD) {
		const oldest = queue[0]
		queue = queue.slice(1)
		stop(oldest.id)
		ready.delete(oldest.id)
		log('the stack was full, so the message at the front went straight out')
		try {
			oldest.release()
		} catch {
			// Its own failure path reports it.
		}
	}
	const timer = setTimeout(() => {
		timers.delete(held.id)
		ready.add(held.id)
		if (queue[0] !== held) {
			log('a message is waiting for the one written before it to go first')
		}
		drain()
	}, held.windowMs)
	timers.set(held.id, timer)
	emit()
	return held
}

/** Undo one message, by id. Every other message stays exactly as it was. */
export function takeBack(id: string): boolean {
	const at = queue.findIndex(one => one.id === id)
	if (at < 0) return false
	const held = queue[at]
	queue = queue.filter(one => one.id !== id)
	ready.delete(id)
	stop(id)
	emit()
	log('taken back before it went')
	try {
		held.restore()
	} catch {
		// The restore path logs its own failures.
	}
	// Taking the front one back can free the next one to go.
	drain()
	return true
}

export function clear(): void {
	for (const id of [...timers.keys()]) stop(id)
	ready.clear()
	if (queue.length === 0) return
	queue = []
	emit()
}
