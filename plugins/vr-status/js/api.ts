/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Discord's side of it. Four calls, all over HTTPS: exchange the code for a
 * token, refresh that token, create the headless session, delete it. Nothing
 * here touches the gateway, the socket or the app's own session.
 *
 * The constants are Meta's public Discord application and the redirect it
 * whitelists, the same pair DaXcess/discord-vr-status and
 * motaz-darawsha/discord-vr-status use. The token endpoint takes the PKCE
 * verifier instead of a client secret, which is why no secret is needed here.
 */
import { base64url, pkce, randomState, sha256 } from './crypto'

export const CLIENT_ID = '1417273808645259344'
export const REDIRECT_URI = 'https://oculus.com/oauth_account_linking/login_redirect'
export const SCOPES = 'identify activities.read activities.write'

const API = 'https://discord.com/api/v10'
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize'
const TOKEN_URL = `${API}/oauth2/token`
const SESSION_URL = `${API}/users/@me/headless-sessions`
const DELETE_URL = `${SESSION_URL}/delete`

const TIMEOUT_MS = 10000

/**
 * The activity Discord stores for the session: the headset, not a game.
 *
 * The platform is the whole point of it, and it is the only field that can say
 * "this session is a VR client": the headless-session endpoint has no other
 * platform field. Which value Discord accepts is what the probe is for.
 */
export function activity(platform: string): Record<string, unknown> {
	return {
		application_id: CLIENT_ID,
		name: '~~',
		// HANG, so the session does not replace a custom status.
		type: 6,
		platform,
	}
}

export class ApiError extends Error {
	status: number
	code: string | null

	constructor(message: string, status = 0, code: string | null = null) {
		super(message)
		this.status = status
		this.code = code
	}

	/** The token is gone for good and only a new login fixes it. */
	get revoked(): boolean {
		return this.code === 'invalid_grant' || this.status === 401
	}
}

function form(fields: Record<string, string>): string {
	return Object.keys(fields)
		.map(key => `${encodeURIComponent(key)}=${encodeURIComponent(fields[key])}`)
		.join('&')
}

/** A string for a log, whatever was thrown at us. Never throws itself. */
export function describe(error: unknown): string {
	try {
		if (error instanceof Error) return error.message || error.name || 'Error'
		if (typeof error === 'string') return error
		if (error === null || error === undefined) return String(error)
		if (typeof error === 'object') {
			const any = error as any
			if (typeof any.message === 'string' && any.message) return any.message
			const json = JSON.stringify(error)
			if (typeof json === 'string') return json.slice(0, 200)
		}
		return String(error)
	} catch {
		return 'an error that could not be described'
	}
}

async function request(url: string, init: any, label: string): Promise<any> {
	const controller =
		typeof AbortController === 'function' ? new AbortController() : null

	// The abort is the polite way to stop a request; the race is the one that
	// works even where AbortController is missing, which is why a hung request
	// cannot leave the plugin waiting forever with nothing in the log.
	let timer: any = null
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			try {
				controller?.abort()
			} catch {
				// Nothing to abort.
			}
			reject(new ApiError(`${label}: timed out`, 0, 'timeout'))
		}, TIMEOUT_MS)
	})

	try {
		const response = await Promise.race([
			fetch(url, {
				...init,
				signal: controller ? controller.signal : undefined,
			}),
			timeout,
		])
		const text = await response.text()
		let body: any = null
		try {
			body = text ? JSON.parse(text) : null
		} catch {
			body = null
		}
		if (!response.ok) {
			const detail =
				body?.error_description ??
				body?.message ??
				(text ? text.slice(0, 160) : String(response.status))
			throw new ApiError(`${label}: ${detail}`, response.status, body?.code ?? body?.error ?? null)
		}
		return body
	} catch (error) {
		if (error instanceof ApiError) throw error
		const message = describe(error)
		if (/abort/i.test(message)) throw new ApiError(`${label}: timed out`, 0, 'timeout')
		throw new ApiError(`${label}: ${message}`, 0, 'network')
	} finally {
		if (timer != null) clearTimeout(timer)
	}
}

/** The page he opens, which fails on purpose on the way back. */
export function authorizeUrl(state: string, challenge: string): string {
	const query = form({
		client_id: CLIENT_ID,
		response_type: 'code',
		redirect_uri: REDIRECT_URI,
		scope: SCOPES,
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
	})
	return `${AUTHORIZE_URL}?${query}`
}

export { pkce, randomState, sha256, base64url }

function param(query: string, key: string): string | null {
	for (const part of query.split('&')) {
		const at = part.indexOf('=')
		if (at < 0) continue
		if (part.slice(0, at) === key) {
			try {
				return decodeURIComponent(part.slice(at + 1).replace(/\+/g, ' '))
			} catch {
				return part.slice(at + 1)
			}
		}
	}
	return null
}

/**
 * The code out of the URL he pastes back.
 *
 * The redirect lands on oculus.com, which is not ours, so the page is an error
 * page and the only thing worth having is the address bar: the code and state
 * are in its query string.
 */
export function parseRedirect(pasted: string): { code: string; state: string | null } {
	const value = (pasted ?? '').trim().replace(/^["']|["']$/g, '')
	if (!value) throw new ApiError('Nothing was pasted.')

	const at = value.indexOf('?')
	const query = at >= 0 ? value.slice(at + 1).split('#')[0] : ''

	const failure = param(query, 'error')
	if (failure) {
		const description = param(query, 'error_description') ?? failure
		throw new ApiError(`Discord refused it: ${description}`)
	}

	const code = param(query, 'code')
	if (code) return { code, state: param(query, 'state') }

	// A bare code is accepted; a whole page is not.
	if (!/^https?:/i.test(value) && value.length <= 200 && !/\s/.test(value)) {
		return { code: value, state: null }
	}
	throw new ApiError('That link has no code. Copy the whole address bar URL.')
}

export interface Tokens {
	accessToken: string
	refreshToken: string
	expiresAt: number
	scope: string
}

export async function exchangeCode(code: string, verifier: string): Promise<Tokens> {
	const body = await request(
		TOKEN_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Accept: 'application/json',
			},
			body: form({
				grant_type: 'authorization_code',
				code,
				redirect_uri: REDIRECT_URI,
				client_id: CLIENT_ID,
				code_verifier: verifier,
			}),
		},
		'login',
	)

	if (!body?.access_token) throw new ApiError('Discord returned no token.', 0, 'no_token')

	return {
		accessToken: body.access_token,
		refreshToken: body.refresh_token ?? '',
		expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1000,
		scope: body.scope ?? '',
	}
}

export async function refreshToken(current: {
	refreshToken: string
}): Promise<Tokens> {
	if (!current.refreshToken) {
		throw new ApiError('The login expired. Tap Log in again.', 401, 'invalid_grant')
	}
	const body = await request(
		TOKEN_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Accept: 'application/json',
			},
			body: form({
				grant_type: 'refresh_token',
				refresh_token: current.refreshToken,
				client_id: CLIENT_ID,
			}),
		},
		'refresh',
	)
	if (!body?.access_token) {
		throw new ApiError('The login expired. Tap Log in again.', 401, 'invalid_grant')
	}
	return {
		accessToken: body.access_token,
		refreshToken: body.refresh_token ?? current.refreshToken,
		expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1000,
		scope: body.scope ?? '',
	}
}

/** Creates the session, or keeps the one named by its token alive. */
export async function createSession(
	accessToken: string,
	sessionToken: string,
	platform: string,
): Promise<string> {
	const payload: any = { activities: [activity(platform)] }
	if (sessionToken) payload.token = sessionToken

	const body = await request(
		SESSION_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: `Bearer ${accessToken}`,
			},
			body: JSON.stringify(payload),
		},
		'session',
	)

	const token = body?.token
	return typeof token === 'string' && token ? token : sessionToken
}

export async function deleteSession(accessToken: string, sessionToken: string): Promise<void> {
	await request(
		DELETE_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: `Bearer ${accessToken}`,
			},
			body: JSON.stringify({ token: sessionToken }),
		},
		'stop',
	)
}
