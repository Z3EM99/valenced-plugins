/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * A short log kept in memory, so the Copy log button can hand over what the
 * plugin did: which of Discord's modules it found, which of them it could not,
 * and anything that threw. Without it a profile that does not show is a guess.
 */
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX = 250
const lines: string[] = []

function stamp(): string {
	const now = new Date()
	const pad = (value: number) => String(value).padStart(2, '0')
	return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

export function log(message: string): void {
	try {
		lines.push(`${stamp()} ${message}`)
		if (lines.length > MAX) lines.shift()
	} catch {
		// A full log is never worth a crash.
	}
}

export function noteError(where: string, error: unknown): void {
	const message = error instanceof Error ? error.message : String(error)
	log(`${where}: ${message}`)
}

export function logText(): string {
	const head = 'Custom Profile log'
	return [head, ...lines].join('\n')
}

export function copyLog(): void {
	try {
		Clipboard.setString(logText())
		log('log copied')
	} catch (error) {
		noteError('copy log', error)
	}
}
