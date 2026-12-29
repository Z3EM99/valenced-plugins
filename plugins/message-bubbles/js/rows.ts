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
 * message row for the jar, which dresses the row at its next bind, and it marks
 * the row so a jar that can read the marker has a second way to tell.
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

/** The marker a jar can read if it survives into the native message. */
const MARKER = 'bubbleStyle'

let pending: string[] = []
let waiting: any = null
let noted = 0
let calls = 0

/**
 * Sends what has been collected so far.
 *
 * One call per batch, never one per row: a scroll that generates hundreds of
 * rows is a handful of calls, because the cap and the timer between them bound
 * the count from both sides.
 */
export function flush(): void {
	if (waiting) {
		clearTimeout(waiting)
		waiting = null
	}
	if (pending.length === 0) return

	const ids = pending
	pending = []
	noted += ids.length
	calls += 1
	noteRows(ids)
}

/** Adds one id, sending at once when the batch is full. */
function add(id: string): void {
	if (pending.includes(id)) return
	pending.push(id)
	if (pending.length >= BATCH_IDS) {
		flush()
		return
	}
	if (!waiting) waiting = setTimeout(flush, BATCH_MS)
}

/**
 * The row as the client built it, plus the marker, and the id noted for the jar.
 *
 * A row that is not a message row, or a message with no id, is handed back
 * untouched: the jar has nothing to match on and nothing to dress.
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

	if (message[MARKER] === 1) return row
	// A copy, never a write: the client may keep the object it built.
	return { ...row, message: { ...message, [MARKER]: 1 } }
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
}

/** What the log says about the rows, in one line. */
export function rowCounts(): string {
	return `rows noted ${noted} in ${calls} calls`
}
