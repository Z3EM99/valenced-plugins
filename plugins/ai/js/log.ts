/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The lines the Copy log row hands him. Every step that can fail on a build
 * this plugin has never run on writes one, so one log says what happened
 * instead of a button that quietly did nothing.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function logLines(): string[] {
	return [...lines]
}

export function logText(): string {
	return lines.length > 0 ? lines.join('\n') : 'AI: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	const failure = error as { body?: { message?: string }; message?: string }
	const message = failure?.body?.message ?? failure?.message ?? String(error)
	log(`${where} failed: ${message}`)
}

/** A short line at the bottom of the screen. */
export function toast(text: string, id = 'com.z3em99.ai'): void {
	try {
		ToastActionCreators.open(id, { text })
	} catch {
		// A toast that cannot be shown is not a failure.
	}
}

/** Copies the log. Returns null when it worked, or why it did not. */
export function copyLog(): string | null {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(logText())
		log('log copied')
		toast('Log copied', 'com.z3em99.ai.log')
		return null
	} catch (error) {
		noteError('clipboard', error)
		return 'This build has no clipboard the plugin can reach.'
	}
}

/** Puts any text on the clipboard. Returns null when it worked. */
export function copyText(text: string): string | null {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(text)
		return null
	} catch (error) {
		noteError('clipboard', error)
		return 'This build has no clipboard the plugin can reach.'
	}
}
