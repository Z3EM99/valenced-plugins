/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

import { Clipboard, ToastActionCreators } from './runtime.ts'

const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function logText(): string {
	return lines.length > 0 ? lines.join('\n') : 'Message Bubbles: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	const message =
		(error as { body?: { message?: string }; message?: string })?.body?.message ??
		(error as { message?: string })?.message ??
		String(error)
	log(`${where} failed: ${message}`)
}

/** Copies the log, for the settings page. */
export function copyLog(): void {
	try {
		Clipboard?.setString?.(logText())
		ToastActionCreators?.open?.('com.z3em99.message-bubbles.log', {
			text: 'Log copied',
		})
		log('log: copied')
	} catch {
		// Nothing to copy to.
	}
}

/** One line per kind of event, so a long session still says what happened. */
const seen = new Set<string>()
export function once(key: string, line: string): void {
	if (seen.has(key)) return
	seen.add(key)
	log(line)
}
