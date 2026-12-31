/**
 * VR Status keeper - one Cloudflare Worker that keeps one Discord headless
 * session ("Online via VR" + the Meta headset badge) alive for one account.
 *
 * Why this exists: the badge is a headless session created through Discord's
 * OAuth2 API. Discord drops it about twenty minutes after the last refresh, so
 * something always on has to re-post it. That is this Worker.
 *
 * Routes
 *   GET  /          status page + login
 *   GET  /login     starts the Discord authorize flow (PKCE, S256)
 *   POST /finish    takes the pasted oculus.com link, swaps the code for a token
 *   POST /check     runs one heartbeat right now
 *   POST /stop      ends the session and pauses
 *   POST /start     starts it again with the stored login
 *   POST /logout    deletes the session and forgets the token
 *   scheduled()     every minute: refresh the token if needed, re-post the session
 *
 * Storage: one KV key, "state". The token lives only there. It is never put in
 * the page, in a URL, in a cookie or in a log. The page shows status only.
 *
 * One Worker, one account. Nothing here accepts a token from a visitor: the
 * only thing it ever takes from the page is the Discord redirect link, whose
 * short-lived code is exchanged for a token by this Worker itself.
 */

const CLIENT_ID = '1417273808645259344';
const REDIRECT_URI = 'https://oculus.com/oauth_account_linking/login_redirect';
const SCOPES = 'identify activities.read activities.write';

const API = 'https://discord.com/api/v10';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const TOKEN_URL = API + '/oauth2/token';
const SESSION_URL = API + '/users/@me/headless-sessions';
const DELETE_URL = SESSION_URL + '/delete';

// The activity Discord stores for the session. platform is the only field that
// says "this is a VR client", and meta_quest is what puts the headset badge up.
const PLATFORM = 'meta_quest';

const REFRESH_SKEW_MS = 5 * 60 * 1000; // refresh this long before the token expires
const ALIVE_MS = 15 * 60 * 1000; // a heartbeat newer than this counts as alive
const SAVE_EVERY_MS = 10 * 60 * 1000; // heartbeat timestamps are saved at most this often
const LOGIN_TTL_MS = 15 * 60 * 1000; // a login attempt older than this is refused
const REQUEST_TIMEOUT_MS = 10 * 1000;

const KEY = 'state';

const EMPTY = {
	accessToken: '',
	refreshToken: '',
	expiresAt: 0,
	scope: '',
	sessionToken: '',
	paused: false,
	lastOk: 0,
	lastError: '',
	lastErrorAt: 0,
	savedAt: 0,
	pending: null,
};

// ---------------------------------------------------------------- utilities

function base64url(bytes) {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(size) {
	return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

async function pkce() {
	const verifier = randomToken(32); // 43 chars, inside PKCE's 43-128
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

function esc(value) {
	return String(value).replace(/[&<>"']/g, c => ({
		'&': '&amp;',
		'<': '&lt;',
		'>': '&gt;',
		'"': '&quot;',
		"'": '&#39;',
	})[c]);
}

function ago(ms) {
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 90) return s + 's';
	const m = Math.round(s / 60);
	if (m < 90) return m + ' min';
	const h = Math.round(m / 60);
	if (h < 48) return h + ' h';
	return Math.round(h / 24) + ' days';
}

function clock(ms) {
	if (!ms) return 'never';
	try {
		return new Intl.DateTimeFormat('en-GB', {
			timeZone: 'Africa/Cairo',
			day: '2-digit',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit',
		}).format(new Date(ms)) + ' Cairo';
	} catch {
		return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
	}
}

class DiscordError extends Error {
	constructor(message, status, code) {
		super(message);
		this.status = status || 0;
		this.code = code || null;
	}
	get revoked() {
		return this.code === 'invalid_grant' || this.status === 401;
	}
}

function signal() {
	try {
		return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	} catch {
		return undefined;
	}
}

async function call(url, init, label) {
	let response;
	let text;
	try {
		response = await fetch(url, { ...init, signal: signal() });
		text = await response.text();
	} catch (error) {
		throw new DiscordError(label + ': could not reach Discord', 0, 'network');
	}
	let body = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = null;
	}
	if (!response.ok) {
		const detail =
			(body && (body.error_description || body.message)) ||
			(text ? text.slice(0, 160) : String(response.status));
		throw new DiscordError(label + ': ' + detail, response.status, (body && (body.code || body.error)) || null);
	}
	return body;
}

function form(fields) {
	return Object.keys(fields)
		.map(k => encodeURIComponent(k) + '=' + encodeURIComponent(fields[k]))
		.join('&');
}

// ------------------------------------------------------------------ Discord

function authorizeUrl(state, challenge) {
	return AUTHORIZE_URL + '?' + form({
		client_id: CLIENT_ID,
		response_type: 'code',
		redirect_uri: REDIRECT_URI,
		scope: SCOPES,
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
	});
}

function param(query, key) {
	for (const part of query.split('&')) {
		const at = part.indexOf('=');
		if (at < 0) continue;
		if (part.slice(0, at) === key) {
			try {
				return decodeURIComponent(part.slice(at + 1).replace(/\+/g, ' '));
			} catch {
				return part.slice(at + 1);
			}
		}
	}
	return null;
}

/** Pull the code out of the link he pasted back from the oculus.com error page. */
function parseRedirect(pasted) {
	const value = String(pasted || '').trim().replace(/^["']|["']$/g, '');
	if (!value) throw new DiscordError('Nothing was pasted.');

	const at = value.indexOf('?');
	const query = at >= 0 ? value.slice(at + 1).split('#')[0] : '';

	const failure = param(query, 'error');
	if (failure) throw new DiscordError('Discord refused it: ' + (param(query, 'error_description') || failure));

	const code = param(query, 'code');
	if (code) return { code, state: param(query, 'state') };

	if (!/^https?:/i.test(value) && value.length <= 200 && !/\s/.test(value)) return { code: value, state: null };
	throw new DiscordError('That link has no code in it. Copy the whole address bar link from the oculus.com page.');
}

async function exchangeCode(code, verifier) {
	const body = await call(
		TOKEN_URL,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
			body: form({
				grant_type: 'authorization_code',
				code,
				redirect_uri: REDIRECT_URI,
				client_id: CLIENT_ID,
				code_verifier: verifier,
			}),
		},
		'login',
	);
	if (!body || !body.access_token) throw new DiscordError('Discord returned no token.');
	return {
		accessToken: body.access_token,
		refreshToken: body.refresh_token || '',
		expiresAt: Date.now() + Number(body.expires_in || 0) * 1000,
		scope: body.scope || '',
	};
}

async function refreshTokens(refreshToken) {
	if (!refreshToken) throw new DiscordError('The login expired. Press Log in again.', 401, 'invalid_grant');
	const body = await call(
		TOKEN_URL,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
			body: form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: CLIENT_ID }),
		},
		'refresh',
	);
	if (!body || !body.access_token) throw new DiscordError('The login expired. Press Log in again.', 401, 'invalid_grant');
	return {
		accessToken: body.access_token,
		refreshToken: body.refresh_token || refreshToken,
		expiresAt: Date.now() + Number(body.expires_in || 0) * 1000,
		scope: body.scope || '',
	};
}

/** Creates the session, or keeps the one named by its token alive. */
async function postSession(accessToken, sessionToken) {
	const payload = {
		activities: [{ application_id: CLIENT_ID, name: '~~', type: 6, platform: PLATFORM }],
	};
	if (sessionToken) payload.token = sessionToken;
	const body = await call(
		SESSION_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: 'Bearer ' + accessToken,
			},
			body: JSON.stringify(payload),
		},
		'session',
	);
	return body && typeof body.token === 'string' && body.token ? body.token : sessionToken;
}

async function deleteSession(accessToken, sessionToken) {
	await call(
		DELETE_URL,
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: 'Bearer ' + accessToken,
			},
			body: JSON.stringify({ token: sessionToken }),
		},
		'stop',
	);
}

// ------------------------------------------------------------------ storage

function store(env) {
	return env && env.VR ? env.VR : null;
}

async function load(env) {
	const kv = store(env);
	if (!kv) throw new Error('KV_NOT_BOUND');
	const raw = await kv.get(KEY, 'json');
	const state = Object.assign({}, EMPTY, raw || {});
	return state;
}

async function save(env, state) {
	const kv = store(env);
	if (!kv) throw new Error('KV_NOT_BOUND');
	state.savedAt = Date.now();
	await kv.put(KEY, JSON.stringify(state));
}

// ------------------------------------------------------------------- engine

async function forget(env, state, message) {
	state.accessToken = '';
	state.refreshToken = '';
	state.expiresAt = 0;
	state.sessionToken = '';
	state.scope = '';
	state.paused = true;
	state.lastOk = 0;
	state.lastError = message;
	state.lastErrorAt = Date.now();
	state.pending = null;
	await save(env, state);
}

async function recordError(env, state, message) {
	const now = Date.now();
	// One save per five minutes at most, so a broken Discord cannot burn the
	// free plan's 1,000 KV writes a day.
	if (message !== state.lastError || now - state.lastErrorAt > 5 * 60 * 1000) {
		state.lastError = message;
		state.lastErrorAt = now;
		await save(env, state);
	}
}

/** One heartbeat: refresh the token if it is close to expiring, then re-post the session. */
async function tick(env, loaded) {
	const state = loaded || (await load(env));
	if (!state.accessToken) return { ok: false, idle: true, message: 'Not connected.' };
	if (state.paused) return { ok: false, idle: true, message: 'Stopped.' };

	const now = Date.now();
	let changed = false;

	if (!state.expiresAt || now > state.expiresAt - REFRESH_SKEW_MS) {
		try {
			const tokens = await refreshTokens(state.refreshToken);
			state.accessToken = tokens.accessToken;
			state.refreshToken = tokens.refreshToken;
			state.expiresAt = tokens.expiresAt;
			state.scope = tokens.scope || state.scope;
			changed = true;
		} catch (error) {
			if (error.revoked) {
				await forget(env, state, 'The login expired. Press Log in again.');
				return { ok: false, message: 'The login expired. Press Log in again.' };
			}
			await recordError(env, state, error.message);
			return { ok: false, message: error.message };
		}
	}

	let token;
	try {
		token = await postSession(state.accessToken, state.sessionToken);
	} catch (error) {
		if (error.revoked) {
			await forget(env, state, 'Discord says the login is no longer valid. Press Log in again.');
			return { ok: false, message: 'Discord says the login is no longer valid. Press Log in again.' };
		}
		if (!state.sessionToken) {
			await recordError(env, state, error.message);
			return { ok: false, message: error.message };
		}
		// The stored session is gone; make a new one.
		try {
			token = await postSession(state.accessToken, '');
		} catch (second) {
			if (second.revoked) {
				await forget(env, state, 'Discord says the login is no longer valid. Press Log in again.');
				return { ok: false, message: 'Discord says the login is no longer valid. Press Log in again.' };
			}
			await recordError(env, state, second.message);
			return { ok: false, message: second.message };
		}
	}

	if (token && token !== state.sessionToken) {
		state.sessionToken = token;
		changed = true;
	}
	if (state.lastError) {
		state.lastError = '';
		state.lastErrorAt = 0;
		changed = true;
	}
	state.lastOk = now;
	if (changed || now - state.savedAt > SAVE_EVERY_MS) await save(env, state);
	return { ok: true, message: 'Live.' };
}

async function stopSession(env) {
	const state = await load(env);
	if (state.sessionToken && state.accessToken) {
		try {
			await deleteSession(state.accessToken, state.sessionToken);
		} catch {
			// A session that will not delete still expires on its own in ~20 min.
		}
	}
	state.sessionToken = '';
	state.paused = true;
	state.lastOk = 0;
	state.lastError = '';
	state.lastErrorAt = 0;
	await save(env, state);
	return { kind: 'ok', text: 'Stopped. The badge is off.' };
}

async function startSession(env) {
	const state = await load(env);
	if (!state.accessToken) return { kind: 'bad', text: 'Not connected. Log in first.' };
	state.paused = false;
	state.lastError = '';
	state.lastErrorAt = 0;
	await save(env, state);
	const result = await tick(env);
	return { kind: result.ok ? 'ok' : 'bad', text: result.ok ? 'Started. Live.' : 'Started, but Discord did not answer: ' + result.message };
}

async function logout(env) {
	const state = await load(env);
	if (state.sessionToken && state.accessToken) {
		try {
			await deleteSession(state.accessToken, state.sessionToken);
		} catch {
			// Ignore: the session dies on its own shortly.
		}
	}
	await save(env, Object.assign({}, EMPTY));
	return { kind: 'ok', text: 'Logged out. The token is gone from this Worker.' };
}

async function finishLogin(env, pasted) {
	const state = await load(env);
	let parsed;
	try {
		parsed = parseRedirect(pasted);
	} catch (error) {
		return { kind: 'bad', text: error.message };
	}

	const pending = state.pending;
	if (!pending || !pending.verifier) return { kind: 'bad', text: 'That login link is no longer waiting. Press Log in with Discord again.' };
	if (Date.now() - Number(pending.at || 0) > LOGIN_TTL_MS) return { kind: 'bad', text: 'That login is more than 15 minutes old. Press Log in with Discord again.' };
	if (parsed.state && parsed.state !== pending.state) return { kind: 'bad', text: 'That link came from an earlier login attempt. Press Log in with Discord again.' };

	let tokens;
	try {
		tokens = await exchangeCode(parsed.code, pending.verifier);
	} catch (error) {
		return { kind: 'bad', text: 'Discord refused the login: ' + error.message };
	}

	state.accessToken = tokens.accessToken;
	state.refreshToken = tokens.refreshToken;
	state.expiresAt = tokens.expiresAt;
	state.scope = tokens.scope;
	state.pending = null;
	state.paused = false;
	state.lastError = '';
	state.lastErrorAt = 0;
	state.lastOk = 0;
	await save(env, state);

	const result = await tick(env, state);
	return result.ok
		? { kind: 'ok', text: 'Connected. The session is live.' }
		: { kind: 'bad', text: 'Connected, but the first heartbeat failed: ' + result.message };
}

// ---------------------------------------------------------------------- page

function render(state, note) {
	const now = Date.now();
	const alive = !!(state.lastOk && now - state.lastOk < ALIVE_MS);
	const problem = state.lastError && state.lastErrorAt > state.lastOk;

	let label;
	let tone;
	if (!state.accessToken) {
		label = 'Not connected';
		tone = 'off';
	} else if (state.paused) {
		label = 'Stopped';
		tone = 'off';
	} else if (problem) {
		label = 'Not alive';
		tone = 'bad';
	} else if (alive) {
		label = 'Alive';
		tone = 'ok';
	} else {
		label = 'Waiting for the next heartbeat';
		tone = 'wait';
	}

	const parts = [];

	parts.push('<div class="status ' + tone + '"><span class="dot"></span>' + esc(label) + '</div>');
	parts.push('<p class="line">Last successful heartbeat: <strong>' + esc(clock(state.lastOk)) + '</strong>' + (state.lastOk ? ' (' + esc(ago(now - state.lastOk)) + ' ago)' : '') + '</p>');
	if (state.lastError) parts.push('<p class="line error">Last error: ' + esc(state.lastError) + ' <span class="dim">' + esc(clock(state.lastErrorAt)) + '</span></p>');

	if (note) parts.push('<div class="note ' + note.kind + '">' + esc(note.text) + '</div>');

	if (!state.accessToken) {
		parts.push('<a class="button primary" href="/login">Log in with Discord</a>');
		parts.push(
			'<ol class="steps">' +
			'<li>Tap the button. Discord opens; approve the request.</li>' +
			'<li>You land on an <b>oculus.com</b> page that shows an error. That is expected.</li>' +
			'<li>Copy the whole link from that page\'s address bar.</li>' +
			'<li>Come back here and paste it below.</li>' +
			'</ol>'
		);
		parts.push(
			'<form method="post" action="/finish" class="paste">' +
			'<textarea name="link" rows="3" placeholder="Paste the oculus.com link here" required></textarea>' +
			'<button class="button primary" type="submit">Connect</button>' +
			'</form>'
		);
	} else if (state.paused) {
		parts.push('<form method="post" action="/start"><button class="button primary" type="submit">Start</button></form>');
		parts.push('<form method="post" action="/logout"><button class="button" type="submit">Log out</button></form>');
	} else {
		parts.push('<form method="post" action="/check"><button class="button" type="submit">Check now</button></form>');
		parts.push('<form method="post" action="/stop"><button class="button danger" type="submit">Stop</button></form>');
		parts.push('<form method="post" action="/logout"><button class="button" type="submit">Log out</button></form>');
	}

	parts.push(
		'<p class="foot">This Worker holds one Discord session for one account and re-sends it every minute. ' +
		'Discord keeps the badge for about twenty minutes after the last one, so a late or missed minute is harmless. ' +
		'The token is stored inside the Worker and never shown on this page.</p>'
	);

	const refresh = state.accessToken && !state.paused ? '<meta http-equiv="refresh" content="30">' : '';

	return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
		'<meta name="viewport" content="width=device-width,initial-scale=1">' +
		'<title>VR Status</title>' + refresh +
		'<style>' +
		':root{color-scheme:dark}' +
		'body{margin:0;padding:24px 18px 48px;background:#0f1115;color:#e7e9ee;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
		'main{max-width:520px;margin:0 auto}' +
		'h1{font-size:20px;font-weight:600;margin:0 0 18px}' +
		'.status{display:flex;align-items:center;gap:10px;font-size:22px;font-weight:600;margin:0 0 14px}' +
		'.dot{width:12px;height:12px;border-radius:50%;background:#8b8f99}' +
		'.status.ok .dot{background:#3ddc84}.status.bad .dot{background:#ff5c5c}.status.wait .dot{background:#f5b942}' +
		'.line{margin:0 0 6px;color:#c3c7d1;font-size:14px}' +
		'.line.error{color:#ff9a9a}' +
		'.dim{color:#7d828d}' +
		'.note{margin:16px 0;padding:12px 14px;border-radius:12px;font-size:14px;background:#1b1f27;border:1px solid #2a2f3a}' +
		'.note.ok{border-color:#2f7a4d;background:#12251a}' +
		'.note.bad{border-color:#7a2f2f;background:#251212}' +
		'.button{display:block;width:100%;box-sizing:border-box;margin:10px 0 0;padding:14px 16px;border-radius:12px;border:1px solid #2f3542;background:#1b1f27;color:#e7e9ee;font-size:16px;font-weight:600;text-align:center;text-decoration:none}' +
		'.button.primary{background:#5865f2;border-color:#5865f2;color:#fff}' +
		'.button.danger{color:#ff9a9a;border-color:#5a2a2a}' +
		'.steps{margin:18px 0 6px;padding-left:22px;color:#c3c7d1;font-size:14px}' +
		'.steps li{margin:6px 0}' +
		'.paste textarea{width:100%;box-sizing:border-box;margin-top:14px;padding:12px;border-radius:12px;border:1px solid #2f3542;background:#151922;color:#e7e9ee;font:14px/1.4 inherit}' +
		'.foot{margin-top:28px;color:#7d828d;font-size:12px}' +
		'</style></head><body><main><h1>VR Status</h1>' + parts.join('') + '</main></body></html>';
}

function html(body, status) {
	return new Response(body, {
		status: status || 200,
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
	});
}

function setupPage(message) {
	return html(
		'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
		'<body style="background:#0f1115;color:#e7e9ee;font:16px/1.5 -apple-system,sans-serif;padding:24px">' +
		'<h1 style="font-size:20px">VR Status</h1><p>' + esc(message) + '</p></body>',
		500
	);
}

// ------------------------------------------------------------------- routes

async function keyOk(request, env) {
	if (!env.ACCESS_KEY) return true;
	const url = new URL(request.url);
	const fromQuery = url.searchParams.get('k');
	if (fromQuery === env.ACCESS_KEY) return true;
	const cookie = request.headers.get('Cookie') || '';
	return cookie.split(';').some(part => part.trim() === 'vr_key=' + env.ACCESS_KEY);
}

async function handle(request, env) {
	if (!(await keyOk(request, env))) return new Response('Not found', { status: 404 });
	if (!store(env)) {
		return setupPage('This Worker has no KV namespace bound. Open the Worker in the Cloudflare dashboard, add a KV namespace binding named VR, and reload.');
	}

	const url = new URL(request.url);
	const path = url.pathname.replace(/\/+$/, '') || '/';
	const method = request.method.toUpperCase();

	try {
		if (path === '/' && method === 'GET') return html(render(await load(env), null));

		if (path === '/login' && method === 'GET') {
			const state = await load(env);
			if (state.accessToken) {
				return html(render(state, { kind: 'info', text: 'Already connected. Press Log out first to connect a different account.' }));
			}
			const { verifier, challenge } = await pkce();
			const value = randomToken(16);
			state.pending = { state: value, verifier, at: Date.now() };
			await save(env, state);
			return new Response(null, { status: 302, headers: { Location: authorizeUrl(value, challenge), 'Cache-Control': 'no-store' } });
		}

		if (path === '/finish' && method === 'POST') {
			const body = await request.text();
			const pasted = new URLSearchParams(body).get('link') || '';
			const note = await finishLogin(env, pasted);
			return html(render(await load(env), note));
		}

		if (path === '/check' && method === 'POST') {
			const result = await tick(env);
			const note = result.idle
				? { kind: 'info', text: result.message }
				: result.ok
					? { kind: 'ok', text: 'Discord answered. The session is live.' }
					: { kind: 'bad', text: result.message };
			return html(render(await load(env), note));
		}

		if (path === '/stop' && method === 'POST') return html(render(await load(env), await stopSession(env)));
		if (path === '/start' && method === 'POST') return html(render(await load(env), await startSession(env)));
		if (path === '/logout' && method === 'POST') return html(render(await load(env), await logout(env)));

		return new Response('Not found', { status: 404 });
	} catch (error) {
		if (error && error.message === 'KV_NOT_BOUND') {
			return setupPage('This Worker has no KV namespace bound. Open the Worker in the Cloudflare dashboard, add a KV namespace binding named VR, and reload.');
		}
		return html(render(Object.assign({}, EMPTY), { kind: 'bad', text: 'Something went wrong: ' + (error && error.message ? error.message : String(error)) }), 500);
	}
}

export default {
	async fetch(request, env) {
		const response = await handle(request, env);
		if (env && env.ACCESS_KEY && new URL(request.url).searchParams.get('k') === env.ACCESS_KEY) {
			response.headers.append('Set-Cookie', 'vr_key=' + env.ACCESS_KEY + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000');
		}
		return response;
	},

	async scheduled(controller, env, ctx) {
		ctx.waitUntil(tick(env).catch(() => {}));
	},
};
