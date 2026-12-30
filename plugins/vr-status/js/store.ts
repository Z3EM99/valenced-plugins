/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * What has to survive a restart: the token pair, and the PKCE pair between the
 * moment the browser opens and the moment the link comes back. Both live in the
 * plugin's own JSON storage, never in a log and never on screen.
 *
 * The copy in memory is the one every caller reads. Reading back from the
 * storage object right after writing to it is not reliable - its write is async
 * and its cache is only filled once the file has been read - and 1.1.1 failed
 * exactly there: the token was written, then read back as empty, so the session
 * was never asked for.
 */
import { react } from './runtime'
import { describe } from './api'
import { log } from './log'

export interface Settings {
	/** The OAuth token that carries activities.write. */
	accessToken: string
	refreshToken: string
	expiresAt: number
	scope: string
	/** The session's own token, while it is alive. */
	sessionToken: string
	/** The pending login: verifier, state, and when the page was opened. */
	verifier: string
	state: string
	pendingAt: number
	/** True after Stop, so a restart does not quietly put the badge back. */
	paused: boolean
	/** The code that was already exchanged, so it is never sent twice. */
	usedCode: string
	/** The platform string the session is created with. */
	platform: string
	/** Whether the platform probe has run on this install. */
	probeDone: boolean
}

export const DEFAULTS: Settings = {
	accessToken: '',
	refreshToken: '',
	expiresAt: 0,
	scope: '',
	sessionToken: '',
	verifier: '',
	state: '',
	pendingAt: 0,
	paused: false,
	usedCode: '',
	platform: 'vr',
	probeDone: false,
}

const KEYS = Object.keys(DEFAULTS) as Array<keyof Settings>

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null
let state: Settings = { ...DEFAULTS }
let written = false
const listeners = new Set<() => void>()

function merge(source: any): Settings {
	const next: any = { ...state }
	if (source && typeof source === 'object') {
		for (const key of KEYS) {
			const value = source[key]
			if (value !== undefined && value !== null) next[key] = value
		}
	}
	return next as Settings
}

function sameState(a: Settings, b: Settings): boolean {
	for (const key of KEYS) if (a[key] !== b[key]) return false
	return true
}

function notify(): void {
	for (const listener of listeners) {
		try {
			listener()
		} catch {
			// One bad listener is not a reason to stop the others.
		}
	}
}

function adopt(value: any): void {
	const next = merge(value)
	if (sameState(state, next)) return
	state = next
	notify()
}

/**
 * Points the plugin at its storage. Safe to call on every render: binding the
 * same storage twice does nothing, and it only notifies when a value actually
 * changed. 1.1.2 bound and notified from the settings component's render, which
 * is what looped React on his phone.
 */
export function bind(next: unknown): void {
	if (next === storage) return
	storage = next
	if (!storage) return

	if (storage.cache) adopt(storage.cache)

	try {
		storage.subscribe?.((value: any) => {
			if (!value) return
			adopt(value)
		})
	} catch {
		// A storage without subscriptions still works through the copy in memory.
	}

	// The storage may still be reading its file when the plugin starts.
	if (!storage.cache && typeof storage.get === 'function') {
		Promise.resolve(storage.get())
			.then((value: any) => {
				if (written) return
				adopt(value)
			})
			.catch(() => {
				// Nothing saved yet.
			})
	}
}

export function settings(): Settings {
	const copy = { ...state }
	// Whatever was written last time, a start has to be able to use it.
	if (typeof copy.platform !== 'string' || copy.platform.length === 0) {
		copy.platform = DEFAULTS.platform
	}
	copy.probeDone = copy.probeDone === true
	copy.paused = copy.paused === true
	copy.expiresAt = Number.isFinite(copy.expiresAt) ? copy.expiresAt : 0
	copy.pendingAt = Number.isFinite(copy.pendingAt) ? copy.pendingAt : 0
	return copy
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	const React = react()
	const [, bump] = React.useState(0)
	React.useEffect(() => {
		const listener = () => bump((value: number) => value + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])
	return settings()
}

export function update(patch: Partial<Settings>): void {
	state = { ...state, ...patch }
	written = true
	notify()
	try {
		const write = storage?.set?.(state, true)
		if (write && typeof write.catch === 'function') {
			write.catch((error: unknown) => log(`storage: the write failed, ${describe(error)}`))
		}
	} catch (error) {
		log(`storage: the write failed, ${describe(error)}`)
	}
}
