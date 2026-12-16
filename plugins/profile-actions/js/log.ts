/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX_LINES = 600
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function logText(): string {
	return lines.length > 0
		? lines.join('\n')
		: 'Profile Actions: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	const message =
		(error as { body?: { message?: string }; message?: string })?.body
			?.message ??
		(error as { message?: string })?.message ??
		String(error)
	log(`${where} failed: ${message}`)
}

export function toast(text: string): void {
	try {
		ToastActionCreators.open('com.z3em99.profile-actions.toast', { text })
	} catch {
		// Nothing to show it with.
	}
}

/** Puts text on the clipboard and says so. */
export function copy(text: string, said: string): boolean {
	try {
		;(Clipboard as unknown as { setString(value: string): void }).setString(
			text,
		)
		toast(said)
		log(`copied ${text}`)
		return true
	} catch (error) {
		noteError('clipboard', error)
		return false
	}
}

export function copyLog(): void {
	copy(logText(), 'Log copied')
}
