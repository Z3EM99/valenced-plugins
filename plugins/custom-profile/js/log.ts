/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * A short log kept in memory, so the Copy log button can hand over what the
 * plugin did: which of Discord's modules it found, which of them it could not,
 * and anything that threw. Without it a profile that does not show is a guess.
 */
import { Clipboard } from '@valenced/externals/react-native-clipboard'

/**
 * The version this build was installed as, read from the manifest at run time. Never a literal: a literal goes stale the
 * moment the manifest is bumped, and a log line that names the wrong build costs more than it tells. When the manifest
 * cannot be read the answer is `unknown`, said plainly rather than guessed.
 */
export function pluginVersion(): string {
	try {
		const manifest = (globalThis as { plugin?: { manifest?: { version?: unknown } } }).plugin?.manifest
		const version = manifest?.version
		if (typeof version === 'string' && version) return version
	} catch {
		// Nothing readable.
	}
	return 'unknown'
}

const MAX = 120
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
	// The message alone: the frames made the log too long to send from a phone
	log(`${where}: ${message}`)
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
