/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one place this plugin sees every message.
 *
 * The client draws no per-message React component, but every chat row comes out
 * of one factory, RowManager.generate, and his own Role Text Color plugin proves
 * it: patch that prototype and you see every row in servers, DMs, group DMs and
 * threads alike. This half does not draw anything. It notes the id of each
 * message row for the jar, which dresses the row at its next bind, and it notes
 * the id before the row is handed back, because that bind is the jar's only
 * chance to dress it.
 *
 * Nothing here touches a message's text or its colour: Role Text Color owns
 * that, and two plugins writing one field would fight without saying so.
 */

import { log, noteError, once } from './log'
import { noteRows } from './native'
import { filters, getModules, instead } from './runtime'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

/** How many ids one call carries at most. */
const BATCH_IDS = 200

/** How long a batch waits for company before it is sent. */
const BATCH_MS = 120

/**
 * How many ids may go to the jar straight away in one frame.
 *
 * The id has to be in the jar's hands *before* the client binds the row it belongs
 * to, because that bind is the jar's only chance to dress it: his 1.2.55 log shows
 * `notedHits=0` across 18 first binds, then 36 of 36 once the rows were rebuilt and
 * the notes had caught up. So the id goes out with the row, not a batch later.
 *
 * The budget is what keeps that honest: a fling that generates five hundred rows in
 * one frame sends forty and queues the rest, so the bridge never becomes the reason
 * a scroll stutters.
 */
const PER_FRAME = 40

/** The window that budget is counted in. */
const WINDOW_MS = 16

let pending: string[] = []
let waiting: any = null
let noted = 0
let calls = 0
let windowStart = 0
let windowCount = 0

/** The ids sent straight out in this window, so one row cannot be noted twice. */
let recent: string[] = []

/** Hands ids to the jar and counts the call. */
function send(ids: string[]): void {
	noted += ids.length
	calls += 1
	noteRows(ids)
}

/**
 * Sends what has been collected so far.
 *
 * The queue holds the ids a frame had no budget for, so this is one call per batch,
 * with the cap and the timer bounding the count from both sides.
 */
export function flush(): void {
	if (waiting) {
		clearTimeout(waiting)
		waiting = null
	}
	if (pending.length === 0) return

	const ids = pending
	pending = []
	send(ids)
}

/**
 * Adds one id.
 *
 * Straight out while the frame has budget left, so the jar knows the row before the
 * bind; queued once the budget is gone, where the old batch and its timer still
 * bound the cost.
 */
function add(id: string): void {
	if (pending.includes(id) || recent.includes(id)) return

	const now = Date.now()
	if (now - windowStart >= WINDOW_MS) {
		windowStart = now
		windowCount = 0
		recent = []
	}
	if (windowCount < PER_FRAME) {
		windowCount += 1
		recent.push(id)
		send([id])
		return
	}

	pending.push(id)
	if (pending.length >= BATCH_IDS) {
		flush()
		return
	}
	if (!waiting) waiting = setTimeout(flush, BATCH_MS)
}

/**
 * The row as the client built it, with its id noted for the jar.
 *
 * The row itself is handed back untouched. Up to 1.2.55 this half carried a copy of the message with
 * a `bubbleStyle` marker on it. The jar's own probe settled that question:
 * `bubbleStyle=no` on his client means the field does not exist on the Message class,
 * so no jar can read a marker there. The copy went with the marker, and the one way
 * this half could freeze a message before the client filled in its text went too.
 *
 * A row that is not a message row, or a message with no id, is handed back untouched:
 * the jar has nothing to match on and nothing to dress.
 */
export function noteRow(row: any): any {
	if (!row || row.type !== MESSAGE_ROW) return row
	const message = row.message
	if (!message || typeof message.id !== 'string' || message.id.length === 0) return row

	try {
		add(message.id)
	} catch (error) {
		noteError('note row', error)
	}

	// What a row and its message actually carry on this build, once. The jar's sweep can
	// see a row's view but cannot name its message - rowMessage=none in his log - and this
	// is the evidence that says which fields exist, instead of a guess at one.
	once(
		'row fields',
		`rows: a row carries ${Object.keys(row).join(', ')}, its message carries ${Object.keys(message).slice(0, 24).join(', ')}`,
	)

	return row
}

/**
 * Hooks the row factory, the way Role Text Color does.
 *
 * The finder hands over the module and the cleanup removes the patch, so a
 * stopped plugin leaves the client's own factory in place.
 */
export function attachRows(cleanup: (fn: () => void) => void): void {
	try {
		// A client without the finder cannot tell us about a row, and saying so once
		// is the difference between a silent miss and a log that explains it.
		const byName = filters?.withName
		if (typeof byName !== 'function') {
			once('rows', 'the module finder is missing, so the jar is never told about a row')
			return
		}

		cleanup(
			getModules(byName('RowManager'), (module: any) => {
				const prototype = module?.default?.prototype ?? module?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					once('rows', 'RowManager.generate is missing, so the jar is never told about a row')
					return
				}

				cleanup(
					instead(
						prototype,
						'generate',
						function (this: unknown, args: any[], original: (...p: any[]) => any) {
							const row = original.apply(this, args)
							try {
								return noteRow(row)
							} catch (error) {
								noteError('row', error)
								return row
							}
						},
					),
				)

				once('rows', 'rows: every message row is noted for the jar')

				try {
					getModules(byName('MessageView'), (module: any) => {
						const view = module?.default?.prototype ?? module?.prototype
						if (!view) return
						const names = Object.getOwnPropertyNames(view).slice(0, 40)
						once('view fields', `rows: MessageView has ${names.join(', ')}`)
					})
				} catch {
					// No MessageView to look at on this client.
				}
			}),
		)
	} catch (error) {
		noteError('row hook', error)
	}
}

/** Stops collecting, and drops anything not yet sent: the jar is going away. */
export function detachRows(): void {
	if (waiting) {
		clearTimeout(waiting)
		waiting = null
	}
	pending = []
	windowStart = 0
	windowCount = 0
	recent = []
}

/** What the log says about the rows, in one line. */
export function rowCounts(): string {
	return `rows noted ${noted} in ${calls} calls`
}
