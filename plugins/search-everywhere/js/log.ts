/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The lines the Copy log row hands him. Every step that can fail on a build
 * this plugin has never run on writes one, so a log says what happened instead
 * of a search box that quietly found nothing.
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

export function logText(): string {
	return lines.length > 0
		? lines.join('\n')
		: 'Search Everywhere: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	const failure = error as { body?: { message?: string }; message?: string }
	const message = failure?.body?.message ?? failure?.message ?? String(error)
	log(`${where} failed: ${message}`)
}

/** A short line at the bottom of the screen. */
export function toast(text: string): void {
	try {
		ToastActionCreators.open('com.z3em99.search-everywhere', { text })
	} catch {
		// A toast that cannot be shown is not a failure.
	}
}

/** Copies the log, for the settings page. */
export function copyLog(): void {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(logText())
		ToastActionCreators.open('com.z3em99.search-everywhere.log', {
			text: 'Log copied',
		})
		log('log: copied')
	} catch {
		// Nothing to copy to.
	}
}
