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
/** Page and route events. Kept apart so a busy console cannot push them out. */
const MAX_MARKS = 80
const marks: string[] = []

/**
 * A lifecycle line: entering the page, the first render, a tab switch, how many
 * rows were drawn. These are what tells a build that never draws from a build
 * that draws and then freezes.
 */
export function mark(line: string): void {
	try {
		const at = new Date().toISOString().slice(11, 19)
		marks.push(`${at} ${line}`)
		if (marks.length > MAX_MARKS) marks.splice(0, marks.length - MAX_MARKS)
	} catch {}
}

export function log(line: string): void {
	try {
		const at = new Date().toISOString().slice(11, 19)
		lines.push(`${at} ${line}`)
		if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
	} catch {}
}

export function logText(): string {
	const head = marks.length > 0 ? marks.join('\n') : 'Console: no page events yet.'
	const tail = lines.length > 0 ? lines.join('\n') : 'Console: nothing logged yet.'
	return `${head}\n---\n${tail}`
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
		ToastActionCreators.open('com.z3em99.console', { text })
	} catch {}
}

/** Puts the plugin's own lines on the clipboard. */
export function copyLog(): void {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(logText())
		ToastActionCreators.open('com.z3em99.console.log', { text: 'Log copied' })
		log('log: copied')
	} catch {}
}
