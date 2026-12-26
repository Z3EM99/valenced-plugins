/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The one message the chip is offering to take back.
 *
 * A send happens outside React, so the chip cannot be told about it through
 * props: the state lives here, and the chip subscribes to it. There is only
 * ever one pending message, because a second send is a second chance to make a
 * mistake and two chips would be two things to read in three seconds.
 */
import { log } from './log'

export type ChipState = 'armed' | 'removed' | 'failed'

export interface Pending {
	/** The chat the message went to, so the chip never offers the wrong one. */
	channelId: string
	messageId: string
	/** How long the window was, so the rail drains over exactly that time. */
	windowMs: number
	state: ChipState
}

let current: Pending | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {
			// A redraw that throws is not a failed undo.
		}
	}
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function pending(): Pending | null {
	return current
}

function stop(): void {
	if (timer !== null) {
		clearTimeout(timer)
		timer = null
	}
}

/** A message just went out: offer it for `windowMs`. */
export function arm(
	channelId: string,
	messageId: string,
	windowMs: number,
): void {
	stop()
	if (current) log('a newer message replaced the one the chip was holding')
	current = { channelId, messageId, windowMs, state: 'armed' }
	emit()
	timer = setTimeout(() => {
		timer = null
		log(`the ${Math.round(windowMs / 1000)}s window closed`)
		clear()
	}, windowMs)
}

/** The window ended one way or the other; the chip says which for a moment. */
export function settle(state: ChipState, lingerMs: number): void {
	if (!current) return
	current = { ...current, state }
	stop()
	emit()
	timer = setTimeout(() => {
		timer = null
		clear()
	}, lingerMs)
}

export function clear(): void {
	stop()
	if (!current) return
	current = null
	emit()
}
