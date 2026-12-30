/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The lines the Copy log row hands back. No token, code, verifier or link is
 * ever written here: a log that carries them is a log that leaks the account.
 */
import { describe } from './api'
import { clipboard, toasts } from './runtime'

const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function logText(): string {
	return lines.length > 0 ? lines.join('\n') : 'VR Status: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	log(`${where} failed: ${describe(error)}`)
}

/** A short line at the bottom of the screen. */
export function toast(text: string): void {
	try {
		toasts()?.open?.('com.z3em99.vr-status', { text })
	} catch {
		// A toast that cannot be shown is not a failure.
	}
}

export function copyLog(): void {
	try {
		const board = clipboard()
		;(board as unknown as { setString(text: string): void })?.setString?.(logText())
		toasts()?.open?.('com.z3em99.vr-status.log', { text: 'Log copied' })
		log('log: copied')
	} catch {
		// Nothing to copy to.
	}
}

/** Reads what he copied in the browser, or an empty string. */
export async function readClipboard(): Promise<string> {
	try {
		const board = clipboard() as unknown as { getString(): string | Promise<string> }
		if (!board || typeof board.getString !== 'function') return ''
		const value = await Promise.resolve(board.getString())
		return typeof value === 'string' ? value.trim() : ''
	} catch {
		return ''
	}
}
