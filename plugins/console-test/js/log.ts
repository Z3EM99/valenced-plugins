/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's own lines: what it patched, what it could not, and the last
 * error it hit. These are the lines the Copy log row on the settings page
 * hands over when something does not work on his build.
 */

import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { ToastActionCreators } from '@valenced/discord/actions'

const MAX_LINES = 120
const lines: string[] = []

export function log(line: string): void {
	try {
		const at = new Date().toISOString().slice(11, 19)
		lines.push(`${at} ${line}`)
		if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
	} catch {}
}

export function logText(): string {
	return lines.length > 0 ? lines.join('\n') : 'Console: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	try {
		const failure = error as { body?: { message?: string }; message?: string }
		const message = failure?.body?.message ?? failure?.message ?? String(error)
		log(`${where} failed: ${message}`)
	} catch {}
}

export function toast(text: string): void {
	try {
		ToastActionCreators.open('com.z3em99.console-test', { text })
	} catch {}
}

/** Puts the plugin's own lines on the clipboard. */
export function copyLog(): void {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(logText())
		ToastActionCreators.open('com.z3em99.console-test.log', { text: 'Log copied' })
		log('log: copied')
	} catch {}
}
