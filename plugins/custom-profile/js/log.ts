/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * A short log kept in memory, so the Copy log button can hand over what the
 * plugin did: which of Discord's modules it found, which of them it could not,
 * and anything that threw. Without it a profile that does not show is a guess.
 */
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX = 400
const lines: string[] = []

function stamp(): string {
	const now = new Date()
	const pad = (value: number) => String(value).padStart(2, '0')
	return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

// The same line over and over (a missing icon asked for by every row) would push the
// lines that matter out of a log this short, so a run of them is kept as one line
let last = ''
let repeats = 0

function flushRepeats(): void {
	if (!repeats) return
	const index = lines.length - 1
	if (index >= 0) lines[index] = `${lines[index]} (x${repeats + 1})`
	repeats = 0
}

export function log(message: string): void {
	try {
		if (message === last) {
			repeats++
			return
		}
		flushRepeats()
		last = message
		lines.push(`${stamp()} ${message}`)
		if (lines.length > MAX) lines.shift()
	} catch {
		// A full log is never worth a crash.
	}
}

export function noteError(where: string, error: unknown): void {
	const message = error instanceof Error ? error.message : String(error)
	log(`${where}: ${message}`)
	// The frames name the call that threw, which the message alone never does
	const stack = error instanceof Error ? error.stack : undefined
	if (stack) {
		for (const line of stack.split('\n').slice(1, 8)) {
			const frame = line.trim()
			if (frame) log(`  ${frame.startsWith('at ') ? frame : `at ${frame}`}`)
		}
	}
}

/**
 * Runs the work one control does, so a throw names that control in the log and
 * the screen it was tapped on stays up.
 */
export function attempt(where: string, run: () => void): void {
	try {
		run()
	} catch (error) {
		noteError(`tap ${where}`, error)
	}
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
