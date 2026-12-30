/*
 * Checks the parts that can be checked without the app: the hash, the link
 * parsing, the whole flow against a stubbed Discord, and that the bundle the
 * client loads evaluates and starts.
 */
import { copyFileSync, readFileSync } from 'node:fs'
import crypto from 'node:crypto'
import * as esbuild from '/tmp/build/node_modules/esbuild/lib/main.js'

let failures = 0
const check = (name, ok, detail = '') => {
	if (!ok) {
		failures++
		console.log(`FAIL ${name} ${detail}`)
	} else {
		console.log(`ok   ${name}`)
	}
}

const build = async (entry, out) => {
	await esbuild.build({
		entryPoints: [entry],
		bundle: true,
		format: 'cjs',
		platform: 'node',
		outfile: out,
		logLevel: 'warning',
	})
	return import(`./${out.replace(/^test\//, '')}`)
}

// ---- crypto, against Node's own ------------------------------------------------
const { sha256, base64url, pkce } = await build('js/crypto.ts', 'test/crypto.cjs')

check(
	'sha256("abc")',
	Buffer.from(sha256(Buffer.from('abc'))).toString('hex') ===
		'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
)

let hashOk = true
for (let n = 0; n < 200; n++) {
	const input = crypto.randomBytes(n)
	if (
		Buffer.from(sha256(new Uint8Array(input))).toString('hex') !==
		crypto.createHash('sha256').update(input).digest('hex')
	) {
		hashOk = false
		console.log(`  mismatch at ${n} bytes`)
		break
	}
}
check('sha256 matches Node for 0..199 bytes', hashOk)

let b64Ok = true
for (let n = 0; n < 40; n++) {
	const input = crypto.randomBytes(n)
	if (base64url(new Uint8Array(input)) !== input.toString('base64url')) {
		b64Ok = false
		console.log(`  mismatch at ${n} bytes`)
		break
	}
}
check('base64url matches Node for 0..39 bytes', b64Ok)

const pair = pkce()
check('verifier is 43 url-safe chars', /^[A-Za-z0-9_-]{43}$/.test(pair.verifier))
check(
	'challenge is sha256(verifier)',
	pair.challenge === crypto.createHash('sha256').update(pair.verifier).digest('base64url'),
)

// ---- the stubs the client would provide ----------------------------------------
const opened = []
const calls = []
let sessions = 0

globalThis.fetch = async (url, init) => {
	calls.push({ url: String(url), init })
	const reply = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
	if (String(url).endsWith('/oauth2/token')) {
		const body = String(init.body)
		if (body.includes('grant_type=authorization_code')) {
			return reply({
				access_token: 'access-1',
				refresh_token: 'refresh-1',
				expires_in: 604800,
				scope: 'identify activities.read activities.write',
			})
		}
		return reply({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 604800 })
	}
	if (String(url).endsWith('/users/@me/headless-sessions')) {
		sessions++
		return reply({ token: `session-${sessions}` })
	}
	if (String(url).endsWith('/users/@me/headless-sessions/delete')) return reply({})
	return { ok: false, status: 404, text: async () => '{}' }
}

const makeStore = () => {
	const store = {
		cache: {},
		loaded: true,
		use() {},
		async get() {
			return store.cache
		},
		async set(value, replace) {
			store.cache = replace ? { ...value } : { ...store.cache, ...value }
		},
	}
	return store
}

const React = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	useState: value => [value, () => {}],
	useEffect: () => {},
	Fragment: 'Fragment',
}

globalThis.plugin = options => options
globalThis.valenced = {
	react: {
		React,
		ReactNative: {
			Linking: {
				openURL: async url => {
					opened.push(url)
				},
			},
		},
	},
	discord: {
		design: {
			Design: {
				Stack: 'Stack',
				TableRow: 'TableRow',
				TableRowGroup: 'TableRowGroup',
				TextField: 'TextField',
				Button: 'Button',
			},
		},
		actions: { ToastActionCreators: { open: () => {} } },
	},
	components: { Page: 'Page', TableRowAssetIcon: 'Icon' },
	externals: { ReactNativeClipboard: { Clipboard: { setString: () => {}, getString: () => '' } } },
}

// ---- link parsing --------------------------------------------------------------
const api = await build('js/api.ts', 'test/api.cjs')
check(
	'parses a redirect',
	(() => {
		const p = api.parseRedirect(
			'https://oculus.com/oauth_account_linking/login_redirect?code=abc123&state=xyz',
		)
		return p.code === 'abc123' && p.state === 'xyz'
	})(),
)
check(
	'refuses a link with no code',
	(() => {
		try {
			api.parseRedirect('https://oculus.com/oauth_account_linking/login_redirect')
			return false
		} catch {
			return true
		}
	})(),
)
check(
	'refuses an error redirect',
	(() => {
		try {
			api.parseRedirect('https://oculus.com/x?error=access_denied&error_description=Nope')
			return false
		} catch (error) {
			return String(error.message).includes('Nope')
		}
	})(),
)

function logHas(text) {
	return logTextAll().includes(text)
}
let logTextAll = () => ''

// ---- the flow ------------------------------------------------------------------
// The app's own stores, stubbed: what the diagnostic lines read.
globalThis.valenced.discord.flux = {
	Stores: {
		SessionsStore: {
			getSessions: () => ({
				'ph-1': { clientInfo: { client: 'mobile' }, status: 'online' },
				'h:9': { clientInfo: { client: 'vr' }, status: 'online' },
			}),
		},
		UserStore: { getCurrentUser: () => ({ id: 'me' }) },
		PresenceStore: { getClientStatus: () => ({ mobile: 'online', vr: 'online' }) },
	},
}

const t = await build('test/entry.ts', 'test/entry.cjs')
const flowFetch = globalThis.fetch
const store = makeStore()
t.bind(store)
t.update({ probeDone: true, platform: 'meta_quest' })

t.session.beginLogin()
await new Promise(r => setTimeout(r, 10))
check('login opened the browser', opened.length === 1, JSON.stringify(opened))
const url = new URL(opened[0])
check('authorize url: client id', url.searchParams.get('client_id') === '1417273808645259344')
check(
	'authorize url: redirect',
	url.searchParams.get('redirect_uri') === 'https://oculus.com/oauth_account_linking/login_redirect',
)
check('authorize url: scopes', url.searchParams.get('scope') === 'identify activities.read activities.write')
check('authorize url: PKCE S256', url.searchParams.get('code_challenge_method') === 'S256')
check('authorize url: has challenge', (url.searchParams.get('code_challenge') ?? '').length === 43)

const pending = { ...store.cache }
check('pending login stored', !!pending.verifier && !!pending.state)
check('status waiting', t.session.currentPhase() === 'waiting')

// a link from an older login is refused before anything is sent
calls.length = 0
const wrong = await t.session.completeLogin(
	'https://oculus.com/oauth_account_linking/login_redirect?code=abc&state=notmine',
)
check('refuses a stale state', wrong === false && calls.length === 0)
check('says why', t.session.currentPhase() === 'error')

// the real one
logTextAll = () => t.logText()
const good = await t.session.completeLogin(
	`https://oculus.com/oauth_account_linking/login_redirect?code=THE-CODE&state=${pending.state}`,
)
check('login accepted', good === true, JSON.stringify(store.cache))
const tokenCall = calls.find(c => c.url.endsWith('/oauth2/token'))
check('token exchange sent', !!tokenCall)
check(
	'token exchange carries the verifier',
	String(tokenCall.init.body).includes(`code_verifier=${encodeURIComponent(pending.verifier)}`),
)
check(
	'token exchange carries the code',
	String(tokenCall.init.body).includes('code=THE-CODE'),
)
check('no client secret sent', !String(tokenCall.init.body).includes('client_secret'))

const sessionCall = calls.find(c => c.url.endsWith('/users/@me/headless-sessions'))
check('session created', !!sessionCall)
const body = JSON.parse(sessionCall.init.body)
check('activity is the headset', body.activities[0].platform === 'meta_quest' && body.activities[0].type === 6)
check('session sent as bearer', sessionCall.init.headers.Authorization === 'Bearer access-1')
check('session token stored', t.settings().sessionToken === 'session-1')
check('phase is live', t.session.currentPhase() === 'live')

// what Discord says about the sessions
check('log names the sessions', logHas('sessions: mobile:online, headless:online'))
check('log names the platforms', logHas('own presence: mobile, vr'))

// the log must not carry the token or the code
const logText = t.logText()
check('log has no access token', !logText.includes('access-1'))
check('log has no refresh token', !logText.includes('refresh-1'))
check('log has no code', !logText.includes('THE-CODE'))
check('log has no verifier', !logText.includes(pending.verifier))

// stop deletes the session
calls.length = 0
t.session.stop()
await new Promise(r => setTimeout(r, 10))
const deleteCall = calls.find(c => c.url.endsWith('/headless-sessions/delete'))
check('stop deletes the session', !!deleteCall && JSON.parse(deleteCall.init.body).token === 'session-1')
check('stop clears the session token', !t.settings().sessionToken)
check('stop pauses', t.settings().paused === true)

// a restart after Stop must not put the badge back
globalThis.fetch = async (url, init) => {
	calls.push({ url: String(url), init })
	return { ok: true, status: 200, text: async () => JSON.stringify({ token: 'session-x' }) }
}
t.update({ accessToken: 'access-keep', refreshToken: 'refresh-keep', expiresAt: Date.now() + 3600000 })
calls.length = 0
t.session.resume()
await new Promise(r => setTimeout(r, 10))
check('a paused plugin stays off after a restart', calls.length === 0, JSON.stringify(calls.map(c => c.url)))

// Start puts it back without a new login
t.session.startSession()
await new Promise(r => setTimeout(r, 10))
check('start clears the pause', t.settings().paused === false)
check('start makes a session', t.settings().sessionToken === 'session-x')
check('start is live', t.session.currentPhase() === 'live')

// ---- a session that died while the app was asleep -------------------------------
globalThis.fetch = flowFetch
let refuseOldSession = true
globalThis.fetch = async (url, init) => {
	calls.push({ url: String(url), init })
	const reply = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
	const target = String(url)
	if (target.endsWith('/users/@me/headless-sessions')) {
		const payload = JSON.parse(init.body)
		if (refuseOldSession && payload.token) {
			return { ok: false, status: 400, text: async () => JSON.stringify({ message: 'Invalid session' }) }
		}
		sessions++
		return reply({ token: `session-${sessions}` })
	}
	if (target.endsWith('/oauth2/token')) {
		return reply({ access_token: 'access-3', refresh_token: 'refresh-3', expires_in: 604800 })
	}
	return reply({})
}

t.update({ sessionToken: 'session-dead' })
calls.length = 0
await t.session.begin()
const retried = calls.filter(c => c.url.endsWith('/users/@me/headless-sessions'))
check('stale session retried without its token', retried.length === 2)
check('a fresh session took its place', t.settings().sessionToken === `session-${sessions}`)
check('live again', t.session.currentPhase() === 'live')

// ---- an access token that needs refreshing --------------------------------------
refuseOldSession = false
t.update({ expiresAt: Date.now() - 1000 })
calls.length = 0
await t.session.begin()
const refreshCall = calls.find(c => c.url.endsWith('/oauth2/token'))
check('expired token refreshed', !!refreshCall && String(refreshCall.init.body).includes('grant_type=refresh_token'))
check('new access token stored', t.settings().accessToken === 'access-3')
const afterRefresh = calls.find(c => c.url.endsWith('/users/@me/headless-sessions'))
check('session used the new token', afterRefresh.init.headers.Authorization === 'Bearer access-3')

// ---- a login Discord no longer accepts ------------------------------------------
globalThis.fetch = async (url, init) => {
	if (String(url).endsWith('/oauth2/token')) {
		return {
			ok: false,
			status: 400,
			text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid refresh token' }),
		}
	}
	return { ok: true, status: 200, text: async () => '{}' }
}
t.update({ expiresAt: Date.now() - 1000 })
await t.session.begin()
check('dead login reported', t.session.currentPhase() === 'error')
check('dead login cleared', !t.settings().accessToken && !t.settings().refreshToken)

// ---- coming back with the link on the clipboard --------------------------------
globalThis.fetch = flowFetch
const clipboard = globalThis.valenced.externals.ReactNativeClipboard.Clipboard

// a fresh copy of the bundle, so the state starts empty like a new app run
copyFileSync('test/entry.cjs', 'test/entry2.cjs')
const t2 = await import('./entry2.cjs')
const store2 = makeStore()
t2.bind(store2)
t2.update({ probeDone: true, platform: 'meta_quest' })
t2.session.beginLogin()
const pending2 = { ...t2.settings() }
clipboard.getString = () =>
	`https://oculus.com/oauth_account_linking/login_redirect?code=CLIP-CODE&state=${pending2.state}`
const picked = await t2.session.resumeFromClipboard()
check('a copied link connects on its own', picked === true && t2.session.currentPhase() === 'live')

// the same link pressed again must not spend the code twice
calls.length = 0
const again = await t2.session.completeLogin(
	`https://oculus.com/oauth_account_linking/login_redirect?code=CLIP-CODE&state=${pending2.state}`,
)
check('the same code is not exchanged twice', again === true && !calls.some(c => c.url.endsWith('/oauth2/token')))

copyFileSync('test/entry.cjs', 'test/entry3.cjs')
const t3 = await import('./entry3.cjs')
const store3 = makeStore()
t3.bind(store3)
t3.update({ probeDone: true, platform: 'meta_quest' })
t3.session.beginLogin()
clipboard.getString = () => 'some other text he copied'
const ignored = await t3.session.resumeFromClipboard()
check('unrelated clipboard is ignored', ignored === false && t3.session.currentPhase() === 'waiting')

clipboard.getString = () =>
	'https://oculus.com/oauth_account_linking/login_redirect?code=OLD&state=someone-elses-state'
const stale = await t3.session.resumeFromClipboard()
check('a link from another login is ignored', stale === false && t3.session.currentPhase() === 'waiting')
clipboard.getString = () => ''

// ---- the platform probe --------------------------------------------------------
// A client that only reports vr once the session was created with meta_quest.
let lastPlatform = ''
const probeCalls = []
globalThis.fetch = async (url, init) => {
	probeCalls.push({ url: String(url), init })
	const reply = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
	if (String(url).endsWith('/users/@me/headless-sessions')) {
		lastPlatform = JSON.parse(init.body).activities[0].platform
		return reply({ token: `probe-${lastPlatform}` })
	}
	if (String(url).endsWith('/headless-sessions/delete')) return reply({})
	if (String(url).endsWith('/oauth2/token')) {
		return reply({ access_token: 'a', refresh_token: 'r', expires_in: 604800 })
	}
	return reply({})
}
globalThis.valenced.discord.flux.Stores.PresenceStore = {
	getClientStatus: () => (lastPlatform === 'meta_quest' ? { mobile: 'online', vr: 'online' } : { mobile: 'online' }),
}

copyFileSync('test/entry.cjs', 'test/entry4.cjs')
const t4 = await import('./entry4.cjs')
const store4 = makeStore()
t4.bind(store4)
t4.update({ accessToken: 'access-probe', refreshToken: 'refresh-probe', expiresAt: Date.now() + 3600000 })
await t4.session.begin()
check('probe found the value that reads back as vr', t4.settings().platform === 'meta_quest', t4.settings().platform)
check('probe is marked done', t4.settings().probeDone === true)
check(
	'probe tried vr first',
	probeCalls.some(c => c.url.endsWith('/headless-sessions') && String(c.init.body).includes('"platform":"vr"')),
)
check('the log names each platform it sent', t4.logText().includes('probe: sending platform vr') && t4.logText().includes('probe: sending platform meta_quest'))
check('the log names the kept value', t4.logText().includes('probe: keeping meta_quest'))
globalThis.fetch = flowFetch
globalThis.valenced.discord.flux.Stores.PresenceStore = { getClientStatus: () => ({ mobile: 'online', vr: 'online' }) }

// ---- the bundle the client loads -----------------------------------------------
calls.length = 0
const source = readFileSync('js/index.js', 'utf8')
const options = eval(source)
check('bundle evaluates to a module', !!options?.default)
check('default has start', typeof options.default?.start === 'function')
check('default has SettingsComponent', typeof options.default?.SettingsComponent === 'function')

const fresh = makeStore()
let cleanup = null
options.default.start({ cleanup: fn => (cleanup = fn), jsonStorage: fresh })
await new Promise(r => setTimeout(r, 20))
check('start with no login sends nothing', calls.length === 0, JSON.stringify(calls.map(c => c.url)))
check('settings renders', !!options.default.SettingsComponent({ api: { jsonStorage: fresh } }))
check('cleanup is a function', typeof cleanup === 'function')

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
