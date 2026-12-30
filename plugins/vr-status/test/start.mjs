/*
 * Starts the plugin the way a reload does: a fresh copy of the bundle, with
 * storage already holding what the last run left. Reports a sync throw, an
 * unhandled rejection, or a settings render that throws.
 */
import { copyFileSync, readFileSync } from 'node:fs'

const unhandled = []
process.on('unhandledRejection', error => unhandled.push(error))

let current = null
const React = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	Fragment: 'Fragment',
	useState(init) {
		const inst = current
		const i = inst.i++
		if (!(i in inst.hooks)) inst.hooks[i] = typeof init === 'function' ? init() : init
		const set = value => {
			const next = typeof value === 'function' ? value(inst.hooks[i]) : value
			if (next !== inst.hooks[i]) {
				inst.hooks[i] = next
				inst.dirty = true
			}
		}
		return [inst.hooks[i], set]
	},
	useEffect(fn) {
		const inst = current
		const i = inst.i++
		if (!(i in inst.hooks)) {
			inst.hooks[i] = true
			inst.effects.push(fn)
		}
	},
}

globalThis.plugin = options => options
globalThis.valenced = {
	react: {
		React,
		ReactNative: {
			Linking: { openURL: async () => {} },
			AppState: { addEventListener: () => ({ remove() {} }) },
		},
	},
	discord: {
		design: {
			Design: {
				Stack: 'Stack',
				TableRow: 'TableRow',
				TableRowGroup: 'Group',
				TextField: 'TextField',
				Button: 'Button',
			},
		},
		actions: { ToastActionCreators: { open: () => {} } },
		flux: {
			Stores: {
				SessionsStore: { getSessions: () => ({ 'h:1': { clientInfo: { client: 'vr' }, status: 'online' } }) },
				UserStore: { getCurrentUser: () => ({ id: 'me' }) },
				PresenceStore: { getClientStatus: () => ({ mobile: 'online', vr: 'online' }) },
			},
		},
	},
	components: { Page: 'Page', TableRowAssetIcon: 'Icon' },
	externals: { ReactNativeClipboard: { Clipboard: { setString: () => {}, getString: () => '' } } },
}

globalThis.fetch = async (url, init) => {
	const reply = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
	if (String(url).endsWith('/users/@me/headless-sessions')) return reply({ token: 'session-1' })
	if (String(url).endsWith('/headless-sessions/delete')) return reply({})
	return reply({ access_token: 'a', refresh_token: 'r', expires_in: 604800 })
}

const makeStore = initial => {
	const store = {
		cache: { ...initial },
		loaded: true,
		use() {},
		async get() {
			return store.cache
		},
		async set(value, replace) {
			store.cache = replace ? value : { ...store.cache, ...value }
		},
		subscribe(callback) {
			store.subscriber = callback
			return () => {}
		},
	}
	return store
}

const base = {
	accessToken: 'access-1',
	refreshToken: 'refresh-1',
	expiresAt: Date.now() + 3600000,
	scope: 'identify activities.read activities.write',
	sessionToken: 'session-1',
	verifier: '',
	state: '',
	pendingAt: 0,
	paused: false,
	usedCode: '',
}

const scenarios = {
	'probe done, value stored': { ...base, platform: 'meta_quest', probeDone: true },
	'probe done, value missing': { ...base, probeDone: true },
	'probe done, value empty': { ...base, platform: '', probeDone: true },
	'probe done, value wrong type': { ...base, platform: 42, probeDone: true },
	'probe done, value null': { ...base, platform: null, probeDone: true },
	'probe half written': { ...base, platform: 'meta_quest' },
	'no probe fields at all': { ...base },
	'corrupt numbers': { ...base, expiresAt: 'x', pendingAt: null, paused: 'yes', platform: {}, probeDone: true },
	'empty storage': {},
}

let failures = 0
let counter = 0

for (const [name, initial] of Object.entries(scenarios)) {
	counter++
	const file = `test/start-${counter}.cjs`
	copyFileSync('test/bundle.cjs', file)
	let options
	try {
		const mod = await import(`./${file.replace('test/', '')}`)
		options = mod.default?.default ?? mod.default
	} catch (error) {
		console.log(`FAIL ${name}: the bundle itself threw: ${error?.message}`)
		failures++
		continue
	}

	const store = makeStore(initial)
	let cleanup = null
	let threw = null
	try {
		options.start({ cleanup: fn => (cleanup = fn), jsonStorage: store })
	} catch (error) {
		threw = error
	}

	await new Promise(resolve => setTimeout(resolve, 60))

	if (threw) {
		console.log(`FAIL ${name}: start threw: ${threw?.message}`)
		failures++
	} else if (unhandled.length > 0) {
		console.log(`FAIL ${name}: unhandled rejection: ${unhandled[0]?.message ?? unhandled[0]}`)
		unhandled.length = 0
		failures++
	} else {
		let renderThrew = null
		try {
			const inst = { hooks: [], effects: [], i: 0, dirty: false }
			current = inst
			options.SettingsComponent({ api: { jsonStorage: store } })
		} catch (error) {
			renderThrew = error
		}
		if (renderThrew) {
			console.log(`FAIL ${name}: settings threw: ${renderThrew?.message}`)
			failures++
		} else {
			console.log(`ok   ${name}`)
		}
	}

	try {
		cleanup?.()
	} catch (error) {
		console.log(`FAIL ${name}: cleanup threw: ${error?.message}`)
		failures++
	}
}

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
