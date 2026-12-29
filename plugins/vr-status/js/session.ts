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
 */
import { React } from './runtime'
import {
	ApiError,
	authorizeUrl,
	createSession,
	deleteSession,
	exchangeCode,
	parseRedirect,
	pkce,
	randomState,
	refreshToken,
} from './api'
import { log, noteError, readClipboard } from './log'
import { settings, update } from './store'
import { Linking } from './runtime'

export type Phase = 'off' | 'waiting' | 'connecting' | 'live' | 'error'

const KEEPALIVE_MS = 60000
const REFRESH_SKEW_MS = 5 * 60000
const PENDING_TTL_MS = 10 * 60000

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

function stopTimer(): void {
	if (timer != null) clearInterval(timer)
	timer = null
}

/** Starts the minute-by-minute keep-alive, if there is a login to use. */
export function begin(): Promise<void> {
	const saved = settings()
	if (!saved.accessToken) {
		publish('off', 'Not connected')
		return Promise.resolve()
	}
	if (timer == null) {
		timer = setInterval(() => {
			void tick()
		}, KEEPALIVE_MS)
	}
	publish('connecting', 'Connecting')
	return tick()
}

/** Runs once when the plugin starts, with whatever storage holds. */
export function resume(): void {
	const saved = settings()
	if (saved.accessToken && !saved.paused) void begin()
	else publish('off', saved.paused ? 'Stopped' : 'Not connected')
}

/** The Start row: carry on with the login that is already stored. */
export function startSession(): void {
	update({ paused: false })
	void begin()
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

function short(failure: unknown): string {
	const message = (failure as ApiError)?.message ?? String(failure)
	if ((failure as ApiError)?.code === 'network') return "Can't reach Discord. Retrying."
	if ((failure as ApiError)?.code === 'timeout') return 'Discord did not answer. Retrying.'
	return message.length > 90 ? `${message.slice(0, 87)}...` : message
}

async function tick(): Promise<void> {
	if (busy) return
	busy = true
	try {
		let saved = settings()
		if (!saved.accessToken) {
			stopTimer()
			publish('off', 'Not connected')
			return
		}

		if (Date.now() > saved.expiresAt - REFRESH_SKEW_MS) {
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

		let token: string
		try {
			token = await createSession(saved.accessToken, saved.sessionToken)
		} catch (error) {
			// The session died while the app was asleep: make a new one instead
			// of failing with the old one's token.
			if (!saved.sessionToken) throw error
			log('session: the old one is gone, making a new one')
			token = await createSession(saved.accessToken, '')
		}

		if (token && token !== saved.sessionToken) update({ sessionToken: token })
		publish('live', 'Live')
	} catch (error) {
		const failure = error as ApiError
		if (failure?.revoked) {
			stopTimer()
			update({ accessToken: '', refreshToken: '', expiresAt: 0, sessionToken: '' })
			publish('error', 'Login expired. Tap Log in again.')
			log(`session: stopped, ${failure.message}`)
		} else {
			publish('error', short(failure))
			log(`session: ${failure?.message ?? error}`)
		}
	} finally {
		busy = false
	}
}

/** The Stop row: the badge goes now, and it stays gone until Start. */
export function stop(): void {
	update({ paused: true })
	shutdown()
	publish('off', 'Stopped')
}

/** What the plugin's own stop does: end the session, keep the login, no pause. */
export function stopForGood(): void {
	shutdown()
}

/** Step one: open Discord's authorize page for the headset's app. */
export function beginLogin(): void {
	const { verifier, challenge } = pkce()
	const state = randomState()
	update({ verifier, state, pendingAt: Date.now() })

	const url = authorizeUrl(state, challenge)
	log('login: opening the authorize page')
	publish('waiting', 'Waiting for the link')

	try {
		const opened = Linking?.openURL?.(url)
		if (opened && typeof opened.catch === 'function') {
			opened.catch((error: unknown) => noteError('open', error))
		}
	} catch (error) {
		noteError('open', error)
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
		const text = await readClipboard()
		if (!text.includes('code=')) return false
		if (!text.includes(saved.state)) return false
		log('login: the copied link is the one we were waiting for')
		return await completeLogin(text)
	} finally {
		picking = false
	}
}

/** Step two: the link he pasted back, exchanged and put to work. */
export async function completeLogin(pasted: string): Promise<boolean> {
	const saved = settings()
	try {
		if (!saved.verifier || !saved.state) {
			throw new ApiError('Tap Log in first.')
		}
		if (Date.now() - saved.pendingAt > PENDING_TTL_MS) {
			update({ verifier: '', state: '', pendingAt: 0 })
			throw new ApiError('That login expired. Tap Log in again.')
		}

		const parsed = parseRedirect(pasted)
		if (parsed.state && parsed.state !== saved.state) {
			throw new ApiError('That link is from an older login. Tap Log in again.')
		}

		publish('connecting', 'Connecting')
		const tokens = await exchangeCode(parsed.code, saved.verifier)
		update({
			accessToken: tokens.accessToken,
			refreshToken: tokens.refreshToken,
			expiresAt: tokens.expiresAt,
			scope: tokens.scope,
			verifier: '',
			state: '',
			pendingAt: 0,
			paused: false,
		})
		log('login: token received')
		await begin()
		return true
	} catch (error) {
		const failure = error as ApiError
		log(`login: ${failure?.message ?? error}`)
		publish('error', short(failure))
		return false
	}
}
