/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The log he copies and sends. One line per thing that happened, with the time.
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
	return lines.length > 0 ? lines.join('\n') : 'Role Probe: nothing logged yet.'
}

/** Copies the log, for the settings page. */
export function copyLog(): void {
	try {
		Clipboard?.setString?.(logText())
		ToastActionCreators?.open?.('com.z3em99.role-probe.log', { text: 'Log copied' })
		log('log: copied')
	} catch {
		// Nothing to copy to.
	}
}
