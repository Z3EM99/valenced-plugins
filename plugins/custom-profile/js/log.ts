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
 * moment the manifest is bumped, and a log line that names the wrong build costs more than it tells.
 *
 * The manifest carries the version as an object (`{ nums: [1, 0, 85], label?: string }`), not as a string, so both
 * shapes are read. The loader does not always have the manifest when the plugin starts, which is why the version is
 * also looked up again a few seconds later and logged then, rather than "unknown" being the only record.
 */
function versionText(value: unknown): string | undefined {
	if (typeof value === 'string' && value) return value
	if (value && typeof value === 'object') {
		const { nums, label } = value as { nums?: unknown; label?: unknown }
		if (Array.isArray(nums) && nums.length > 0 && nums.every(part => typeof part === 'number')) {
			const text = nums.join('.')
			return typeof label === 'string' && label ? `${text} ${label}` : text
		}
	}
	return undefined
}

/** Every place the loader has been seen to hold this plugin's own manifest, nearest first */
function readVersion(): string | undefined {
	try {
		const scope = globalThis as {
			plugin?: {
				manifest?: { version?: unknown }
				plugin?: { manifest?: { version?: unknown } }
				definition?: { manifest?: { version?: unknown } }
			}
		}
		const places = [scope.plugin?.manifest?.version, scope.plugin?.plugin?.manifest?.version, scope.plugin?.definition?.manifest?.version]
		for (const place of places) {
			const text = versionText(place)
			if (text) return text
		}
	} catch {
		// Nothing readable this time.
	}
	return undefined
}

let versionSaid = ''

export function pluginVersion(): string {
	return readVersion() ?? 'unknown'
}

/** Said once, the moment the manifest can be read: the start line may have run before the loader had it */
export function sayVersionWhenKnown(): void {
	const found = readVersion()
	if (!found || found === versionSaid) return
	versionSaid = found
	log(`Custom Profile ${found} running`)
}

/** Looks again after start, in case the manifest arrives a moment late */
export function watchVersion(): void {
	for (const delay of [1000, 3000, 10000]) {
		try {
			setTimeout(sayVersionWhenKnown, delay)
		} catch {
			// No timers: the settings page still says it the first time it is opened.
		}
	}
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
