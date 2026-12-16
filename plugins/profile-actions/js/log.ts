/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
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
	return lines.length > 0 ? lines.join('\n') : 'Profile Actions: nothing logged yet.'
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
	log(text)
}

export function copy(text: string, said: string): void {
	try {
		;(Clipboard as unknown as { setString(value: string): void }).setString(text)
		toast(said)
	} catch (error) {
		noteError('copy', error)
	}
}

export function copyLog(): void {
	try {
		;(Clipboard as unknown as { setString(value: string): void }).setString(
			logText(),
		)
		toast('Log copied')
	} catch {
		// Nothing to copy to.
	}
}
