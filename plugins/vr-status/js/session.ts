/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The session, and the only state the screen shows.
 *
 * A headless session is created over HTTPS with the OAuth token and kept alive
 * by sending it again every minute; Discord drops it after twenty minutes of
 * silence. That is the whole mechanism, and it is the reason this plugin never
 * touches the gateway, the socket or the app's own identify frame: the earlier
 * versions that patched those were the ones that asked for a reload and then
 * looped at the login screen.
 *
 * Every step prints its outcome. 1.1.1 went silent after "token received" and
 * that silence was the bug report: nothing said whether the session call ran,
 * hung or never happened.
 */
import { linking, react } from './runtime'
import {
	ApiError,
	authorizeUrl,
	describe,
	createSession,
	deleteSession,
	exchangeCode,
	parseRedirect,
	pkce,
	randomState,
	refreshToken,
} from './api'
import { log, noteError, readClipboard } from './log'
import { presenceLine, sessionLine } from './diagnose'
import { settings, update } from './store'

export type Phase = 'off' | 'waiting' | 'connecting' | 'live' | 'error'

/**
 * The platform the session is created with.
 *
 * Not "vr": Discord rejects that with Invalid Form Body, so the field is checked
 * against a list and this is the value that belongs in it. The probe that tried
 * others is gone; there is nothing left to try.
 */
const PLATFORM = 'meta_quest'

const KEEPALIVE_MS = 60000
const REFRESH_SKEW_MS = 5 * 60000
const PENDING_TTL_MS = 10 * 60000
const DOUBLE_TAP_MS = 3000

let phase: Phase = 'off'
let text = 'Not connected'
let liveSince = 0

const listeners = new Set<() => void>()

function publish(next: Phase, message: string): void {
	phase = next
	text = message
	if (next === 'live') {
		if (!liveSince) liveSince = Date.now()
	} else {
		liveSince = 0
	}
	for (const listener of listeners) {
		try {
			listener()
		} catch {
			// One bad listener is not a reason to stop the others.
		}
	}
}

/** The status line, and a redraw whenever it changes. */
export function useRuntime(): { phase: Phase; text: string; liveSince: number } {
	const React = react()
	const [, bump] = React.useState(0)
	React.useEffect(() => {
		const listener = () => bump((value: number) => value + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])
	return { phase, text, liveSince }
}

export function currentPhase(): Phase {
	return phase
}

let timer: any = null
let busy = false
let lastOpen = 0

function stopTimer(): void {
	if (timer != null) clearInterval(timer)
	timer = null
}

function short(failure: unknown): string {
	const message = describe(failure)
	if ((failure as ApiError)?.code === 'network') return "Can't reach Discord. Retrying."
	if ((failure as ApiError)?.code === 'timeout') return 'Discord did not answer. Retrying.'
	return message.length > 90 ? `${message.slice(0, 87)}...` : message
}

let disposed = false
const timers = new Set<any>()

/** Nothing scheduled survives the plugin being turned off. */
export function dispose(): void {
	disposed = true
	stopTimer()
	for (const id of timers) clearTimeout(id)
	timers.clear()
}

/** One pass: refresh if needed, then create or renew the session. */
async function tick(): Promise<boolean> {
	if (disposed) return false
	if (busy) return phase === 'live'
	busy = true

	// A request that never answers must not look like a plugin that did nothing.
	const watch = setTimeout(() => {
		if (busy) log('session: still waiting for Discord')
	}, 20000)
	timers.add(watch)

	try {
		let saved = settings()
		if (!saved.accessToken) {
			stopTimer()
			publish('off', 'Not connected')
			log('session: no login stored, nothing to do')
			return false
		}

		if (Date.now() > saved.expiresAt - REFRESH_SKEW_MS) {
			log('token: refreshing')
			const tokens = await refreshToken(saved)
			update({
				accessToken: tokens.accessToken,
				refreshToken: tokens.refreshToken,
				expiresAt: tokens.expiresAt,
				scope: tokens.scope,
			})
			saved = settings()
			log('token: refreshed')
		}

		const platform = PLATFORM

		const first = phase !== 'live'
		if (first) {
			log('session: creating')
			log(`session: platform ${platform}`)
		}

		let token: string
		try {
			token = await createSession(saved.accessToken, saved.sessionToken, platform)
		} catch (error) {
			if (!saved.sessionToken) throw error
			// The stored session is gone. Say why before remaking it: the reason
			// was swallowed here, and that silence is what made 1.1.5 unreadable.
			log(`session: the stored one failed (${describe(error)}), making a new one`)
			if (disposed) return false
			token = await createSession(saved.accessToken, '', platform)
			log('session: the new one answered')
		}

		if (token && token !== saved.sessionToken) update({ sessionToken: token })
		if (first) {
			log('session: live')
			log(sessionLine())
			log(presenceLine())
		}
		publish('live', 'Live')
		return true
	} catch (error) {
		// Nothing from here may escape: an error thrown while reporting an error
		// is how a plugin ends up disabled with a log that stops mid-sentence.
		try {
			const failure = error as ApiError
			if (failure?.revoked) {
				stopTimer()
				update({ accessToken: '', refreshToken: '', expiresAt: 0, sessionToken: '' })
				publish('error', 'Login expired. Tap Log in again.')
				log(`session: stopped, ${describe(error)}`)
			} else {
				publish('error', short(failure))
				log(`session: failed, ${describe(error)}`)
			}
		} catch {
			// Reporting failed too; the next tick tries again.
		}
		return false
	} finally {
		clearTimeout(watch)
		timers.delete(watch)
		busy = false
	}
}

/** Starts the minute-by-minute keep-alive, if there is a login to use. */
export function begin(): Promise<boolean> {
	const saved = settings()
	if (!saved.accessToken) {
		publish('off', 'Not connected')
		log('session: no login stored')
		return Promise.resolve(false)
	}
	if (timer == null) {
		timer = setInterval(() => {
			void tick()
		}, KEEPALIVE_MS)
	}
	if (phase !== 'live') publish('connecting', 'Connecting')
	return tick()
}

/** Runs once when the plugin starts, with whatever storage holds. */
export function resume(): void {
	const saved = settings()
	if (saved.paused) {
		publish('off', 'Stopped')
		log('start: stopped last time, so nothing was started')
		return
	}
	if (!saved.accessToken) {
		publish('off', 'Not connected')
		log(`start: no login yet${saved.verifier ? ', a login is pending' : ''}`)
		return
	}
	log('start: resuming with the stored login')
	void begin()
}

/** The Start row, and the retry when a session did not come up. */
export function startSession(): Promise<boolean> {
	update({ paused: false })
	return begin()
}

/** Ends the session for good, without touching the stored login. */
function shutdown(): void {
	const saved = settings()
	stopTimer()
	if (saved.sessionToken && saved.accessToken) {
		deleteSession(saved.accessToken, saved.sessionToken)
			.then(() => log('session: deleted'))
			.catch(error => noteError('stop', error))
	}
	if (saved.sessionToken) update({ sessionToken: '' })
}

/** The Stop row: the badge goes now, and it stays gone until Start. */
export function stop(): void {
	update({ paused: true })
	shutdown()
	publish('off', 'Stopped')
	log('stop: the session was ended')
}

/** What the plugin's own stop does: end the session, keep the login, no pause. */
export function stopForGood(): void {
	shutdown()
	dispose()
}

/** Step one: open Discord's authorize page for the headset's app. */
export function beginLogin(): void {
	if (Date.now() - lastOpen < DOUBLE_TAP_MS) {
		log('login: a second tap was ignored')
		return
	}
	lastOpen = Date.now()

	const { verifier, challenge } = pkce()
	const state = randomState()
	update({ verifier, state, pendingAt: Date.now(), usedCode: '' })

	const url = authorizeUrl(state, challenge)
	log('login: opening the authorize page')
	publish('waiting', 'Waiting for the link')

	try {
		const opened = linking()?.openURL?.(url)
		if (opened && typeof opened.catch === 'function') {
			opened
				.then(() => log('login: the browser took it'))
				.catch((error: unknown) => {
					noteError('open', error)
					publish('error', 'Could not open the browser.')
				})
		}
	} catch (error) {
		noteError('open', error)
		publish('error', 'Could not open the browser.')
	}
}

let picking = false

/**
 * He is back in Discord with the redirect on the clipboard.
 *
 * The browser cannot hand the URL back to the app, so this is the closest the
 * flow gets to automatic: when a login is pending and the clipboard holds the
 * redirect that matches its state, the code is taken from there. The state check
 * is what makes it safe: a link that is not this login's is ignored, not sent.
 */
export async function resumeFromClipboard(): Promise<boolean> {
	if (picking) return false

	const saved = settings()
	if (!saved.verifier || !saved.state) return false
	if (phase !== 'waiting' && phase !== 'error') return false
	if (Date.now() - saved.pendingAt > PENDING_TTL_MS) return false

	picking = true
	try {
		const clipboard = await readClipboard()
		if (!clipboard.includes('code=')) return false
		if (!clipboard.includes(saved.state)) return false
		log('login: the copied link is the one we were waiting for')
		return await completeLogin(clipboard)
	} finally {
		picking = false
	}
}

/**
 * The link, exchanged and put to work. The pending login stays until the
 * session is actually live, and a code that was already spent is never sent
 * twice: that is what the second press used to do.
 */
export async function completeLogin(pasted: string): Promise<boolean> {
	const saved = settings()
	try {
		const parsed = parseRedirect(pasted)

		if (saved.usedCode && parsed.code === saved.usedCode && saved.accessToken) {
			log('login: that link was already used, so the session is what is retried')
			return await startSession()
		}

		if (!saved.verifier || !saved.state) {
			throw new ApiError('Tap Log in first.')
		}
		if (Date.now() - saved.pendingAt > PENDING_TTL_MS) {
			throw new ApiError('That login expired. Tap Log in again.')
		}
		if (parsed.state && parsed.state !== saved.state) {
			throw new ApiError('That link is from an older login. Tap Log in again.')
		}

		publish('connecting', 'Connecting')
		log('login: exchanging the code')
		const tokens = await exchangeCode(parsed.code, saved.verifier)
		log('login: token received')
		update({
			accessToken: tokens.accessToken,
			refreshToken: tokens.refreshToken,
			expiresAt: tokens.expiresAt,
			scope: tokens.scope,
			usedCode: parsed.code,
		})

		const live = await begin()
		if (live) {
			update({ verifier: '', state: '', pendingAt: 0 })
			log('login: done, the session is live')
		} else {
			log('login: the session did not come up; Connect retries it')
		}
		return live
	} catch (error) {
		log(`login: ${describe(error)}`)
		publish('error', short(error))
		return false
	}
}

/**
 * The Connect button, whatever state it finds: a link in the field, a link on
 * the clipboard, or a login that only needs its session retried.
 */
export async function connect(pasted: string): Promise<boolean> {
	const typed = (pasted ?? '').trim()
	const candidate = typed || (await readClipboard())

	if (candidate.includes('code=')) {
		return await completeLogin(candidate)
	}

	if (settings().accessToken) {
		log('connect: no link, so the session is what is retried')
		return await startSession()
	}

	log('connect: no link and no login')
	publish('error', 'Tap Log in first.')
	return false
}
