/**
 * The lines Copy log hands back. Every step that can fail on a build this
 * plugin has never run on writes one, so a log says what happened instead of a
 * page that quietly shows nothing.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	try {
		const at = new Date().toISOString().slice(11, 19)
		lines.push(`${at} ${line}`)
		if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
	} catch {
		// A log that cannot be written is not a failure.
	}
}

export function logText(): string {
	try {
		return lines.length > 0 ? lines.join('\n') : 'Discord Extensions: nothing logged yet.'
	} catch {
		return 'Discord Extensions: nothing logged yet.'
	}
}

export function noteError(where: string, error: unknown): void {
	try {
		const failure = error as { body?: { message?: string }; message?: string }
		const message = failure?.body?.message ?? failure?.message ?? String(error)
		log(`${where} failed: ${message}`)
	} catch {
		// Nothing else to do.
	}
}

/** A short line at the bottom of the screen. */
export function toast(text: string): void {
	try {
		ToastActionCreators.open('com.z3em99.discord-extensions', { text })
	} catch {
		// A toast that cannot be shown is not a failure.
	}
}

/** Copies the log, for the settings page. */
export function copyLog(): void {
	try {
		;(Clipboard as unknown as { setString(text: string): void }).setString(logText())
		ToastActionCreators.open('com.z3em99.discord-extensions.log', { text: 'Log copied' })
		log('log: copied')
	} catch {
		// Nothing to copy to.
	}
}
