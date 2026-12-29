/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The half that talks to the jar.
 *
 * This client draws no per-message view in JavaScript - the message list is a
 * native host component - so the bubble is painted on the Android side, where the
 * row's own view exists. The jar hooks the message view and sets a rounded
 * background on the message body; everything here is the two calls it accepts.
 *
 * There is no signed-in user here any more. One colour for every bubble means the
 * jar never has to work out which message is his, so the plugin no longer looks for
 * an id, and no longer re-sends the style five seconds in when the client finally
 * knows who is signed in: that re-send was the moment his rows went wrong.
 */

import { log, noteError, once } from './log'
import { native } from './runtime'
import { nativeStyle } from './style'
import type { Settings } from './store'

export const SET_STYLE = 'com.z3em99.message-bubbles.setStyle'
export const CLEAR = 'com.z3em99.message-bubbles.clear'
export const STATUS = 'com.z3em99.message-bubbles.status'
export const NOTE_ROWS = 'com.z3em99.message-bubbles.noteRows'

/** The bridge, or null when this build of the client has none. */
function bridge(): any {
	try {
		const call = (native as any)?.callNativeMethodSync
		return typeof call === 'function' ? call : null
	} catch {
		return null
	}
}

/**
 * One line with the style that went to the jar.
 *
 * Short on purpose: the colour, whether the style is a gradient, and the shape of
 * the pill. It is the line that tells a log why the phone looks the way it does.
 */
export function logStyle(current: Settings): void {
	try {
		const style = JSON.parse(nativeStyle(current))
		const gradient = style.mineGradient.length > 0 ? ` gradient ${style.mineGradient.join(' to ')}` : ''
		log(
			`bubble: colour ${style.color}${gradient}, radius ${style.radius}, padding ${style.padding} x ${style.paddingY}`,
		)
	} catch (error) {
		noteError('style line', error)
	}
}

/**
 * Sends the current settings to the jar, or clears the bubble when it is off.
 *
 * `initial` is true for the one push at start and false for every push from a
 * setting he changed, and it is always in the JSON: the jar reads it to decide
 * whether rows on screen may keep their layout and pick the style up at their
 * next bind.
 */
export function pushStyle(current: Settings, initial = false): void {
	const call = bridge()
	if (!call) {
		once('no bridge', 'no native bridge in this client, so no bubble was sent')
		return
	}

	try {
		if (current.bubbleOn === false) call(CLEAR, [])
		else call(SET_STYLE, [nativeStyle(current, initial)])
	} catch (error) {
		noteError('native style', error)
	}
}

/** How long a coalesced push waits when the client has no frame callback. */
const PUSH_MS = 16

let queued: Settings | null = null
let cancelScheduled: (() => void) | null = null

/** Runs `run` on the next frame, and hands back the way to call it off. */
function nextFrame(run: () => void): () => void {
	try {
		const raf = (globalThis as any).requestAnimationFrame
		const cancel = (globalThis as any).cancelAnimationFrame
		if (typeof raf === 'function' && typeof cancel === 'function') {
			const id = raf(run)
			return () => cancel(id)
		}
	} catch {
		// No frame callback here: a short timer does the same job.
	}
	const id = setTimeout(run, PUSH_MS)
	return () => clearTimeout(id)
}

/**
 * Sends a change to the jar at most once a frame, with the last value of the frame.
 *
 * A slider drag is one change per gesture event, and every one of them used to be a
 * synchronous native call that made the jar repaint the rows on screen - dozens of
 * repaints for one drag, on the same thread that draws the finger. Coalescing keeps
 * the phone to one repaint a frame and always ends on the value he let go at, and the
 * pill in the preview still follows his finger, because that reads the setting and
 * not the jar.
 */
export function pushStyleSoon(current: Settings): void {
	queued = current
	if (cancelScheduled) return

	cancelScheduled = nextFrame(() => {
		cancelScheduled = null
		const next = queued
		queued = null
		if (next) pushStyle(next, false)
	})
}

/** Drops a change still waiting: the plugin is stopping and the jar is being cleared. */
export function cancelPush(): void {
	if (cancelScheduled) {
		try {
			cancelScheduled()
		} catch {
			// A frame that has already run has nothing to call off.
		}
		cancelScheduled = null
	}
	queued = null
}

/**
 * Writes the jar's own status line to the log, exactly as the jar hands it over.
 *
 * One plain string with the counts the jar keeps: binds, dressed rows, bare rows,
 * pushes, revived rows, rechecks, rejects, the body selection. It is logged as it
 * comes, never parsed, reformatted or trimmed, so the numbers he reads are the
 * jar's own words. A jar that cannot answer says so plainly instead of leaving a
 * gap where a line should be.
 */
export function logStatus(): void {
	const call = bridge()
	if (!call) {
		log('bubble status: no native bridge in this client')
		return
	}

	try {
		const answer = call(STATUS, [])
		if (typeof answer !== 'string' || answer.length === 0) {
			log(`bubble status: the jar answered with ${answer === null ? 'nothing' : typeof answer}`)
			return
		}
		log(answer)
	} catch (error) {
		const message =
			(error as { body?: { message?: string }; message?: string })?.body?.message ??
			(error as { message?: string })?.message ??
			String(error)
		log(`bubble status failed: ${message}`)
	}
}

/**
 * Tells the jar which message rows the client has just made.
 *
 * One call per batch, with a JSON array of message ids. The jar dresses a row at
 * its next bind when that row's message id is in the set, which is how a bubble
 * reaches every message without the jar having to guess from the text.
 */
export function noteRows(ids: string[]): void {
	const call = bridge()
	if (!call || ids.length === 0) return
	try {
		call(NOTE_ROWS, [JSON.stringify(ids)])
	} catch (error) {
		noteError('note rows', error)
	}
}

/** Takes every bubble off the screen and leaves the rows as Discord drew them. */
export function clearStyle(): void {
	const call = bridge()
	if (!call) return
	try {
		call(CLEAR, [])
	} catch (error) {
		noteError('native clear', error)
	}
}
