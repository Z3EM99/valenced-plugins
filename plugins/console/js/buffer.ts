/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one buffer everything lands in. It lives in memory only and stops at 500
 * lines: the oldest line goes when the next one arrives, and the page says so
 * instead of dropping it quietly.
 */

export type Kind = 'log' | 'error' | 'event' | 'net' | 'react' | 'cmd'

export interface NetDetail {
	method?: string
	url?: string
	requestHeaders?: Array<[string, string]>
	requestBody?: string
	status?: number | string
	statusText?: string
	responseHeaders?: Array<[string, string]>
	responseBody?: string
	ms?: number
}

export interface Entry {
	id: number
	at: number
	kind: Kind
	/** log | info | warn | error, or the stream's own name. */
	level: string
	text: string
	/** An error's stack, hung under its line. */
	stack?: string
	/** A short second line: status and timing for a request, the payload's shape for an event. */
	detail?: string
	/** Everything a captured request carries, for the row that opens. */
	net?: NetDetail
}

export const LIMIT = 500

/** One line is cut here: a single huge object cannot take the whole buffer. */
const MAX_TEXT = 4000

let entries: Entry[] = []
let dropped = 0
let nextId = 1
let version = 0
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | null = null

function emit(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {
			// A page that cannot redraw is not a reason to lose a line.
		}
	}
}

/** Redraws are gathered: a burst of console lines must not redraw for each one. */
function notify(): void {
	version++
	if (timer) return
	try {
		timer = setTimeout(() => {
			timer = null
			emit()
		}, 200)
	} catch {
		timer = null
		emit()
	}
}

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function getVersion(): number {
	return version
}

export function list(): Entry[] {
	return entries
}

export function droppedCount(): number {
	return dropped
}

export function push(
	kind: Kind,
	level: string,
	text: unknown,
	extra?: { stack?: string; detail?: string; net?: NetDetail },
): void {
	let line: string
	try {
		line = typeof text === 'string' ? text : String(text)
	} catch {
		line = '[unprintable]'
	}
	if (line.length > MAX_TEXT) line = `${line.slice(0, MAX_TEXT)} …`

	entries = entries.concat({
		id: nextId++,
		at: Date.now(),
		kind,
		level,
		text: line,
		stack: extra?.stack,
		detail: extra?.detail,
		net: extra?.net,
	})
	if (entries.length > LIMIT) {
		dropped += entries.length - LIMIT
		entries = entries.slice(entries.length - LIMIT)
	}
	notify()
}

export function clear(): void {
	entries = []
	dropped = 0
	version++
	if (timer) {
		clearTimeout(timer)
		timer = null
	}
	emit()
}
