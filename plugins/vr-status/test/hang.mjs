/*
 * The exact sequence from his 1.1.5 log: a start with a stored login, the
 * stored session rejected, the remake issued, and the remake never answering.
 * The plugin has to say why, give up on that request, and stay alive.
 */
import { copyFileSync, readFileSync } from 'node:fs'

const unhandled = []
process.on('unhandledRejection', error => unhandled.push(error))

globalThis.plugin = options => options
let current = null
const React = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	Fragment: 'Fragment',
	useState(init) {
		const inst = current
		const i = inst.i++
		if (!(i in inst.hooks)) inst.hooks[i] = typeof init === 'function' ? init() : init
		return [inst.hooks[i], () => {}]
	},
	useEffect() {},
}
globalThis.valenced = {
	react: { React, ReactNative: { Linking: {}, AppState: { addEventListener: () => ({ remove() {} }) } } },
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
		flux: { Stores: {} },
	},
	components: { Page: 'Page', TableRowAssetIcon: 'Icon' },
	externals: {
		ReactNativeClipboard: {
			Clipboard: {
				captured: '',
				setString(text) {
					this.captured = text
				},
				getString: () => '',
			},
		},
	},
}

let posts = 0
globalThis.fetch = async (url, init) => {
	if (String(url).endsWith('/users/@me/headless-sessions')) {
		posts++
		const body = JSON.parse(init.body)
		if (body.token) {
			return { ok: false, status: 400, text: async () => JSON.stringify({ message: 'Invalid session' }) }
		}
		return new Promise(() => {}) // never answers
	}
	return { ok: true, status: 200, text: async () => '{}' }
}

copyFileSync('test/bundle.cjs', 'test/hang-bundle.cjs')
const mod = await import('./hang-bundle.cjs')
const options = mod.default?.default ?? mod.default

const store = {
	cache: {
		accessToken: 'access-1',
		refreshToken: 'refresh-1',
		expiresAt: Date.now() + 3600000,
		sessionToken: 'dead-session',
		platform: 'vr',
		probeDone: true,
	},
	loaded: true,
	use() {},
	async get() {
		return store.cache
	},
	async set(value, replace) {
		store.cache = replace ? value : { ...store.cache, ...value }
	},
	subscribe() {
		return () => {}
	},
}

let cleanup = null
let threw = null
try {
	options.start({ cleanup: fn => (cleanup = fn), jsonStorage: store })
} catch (error) {
	threw = error
}

console.log(threw ? `FAIL start threw: ${threw.message}` : 'ok   start returned')
await new Promise(resolve => setTimeout(resolve, 12000))

// Read the log the way he does: through the Copy log row.
const board = globalThis.valenced.externals.ReactNativeClipboard.Clipboard
const inst = { hooks: [], effects: [], i: 0, dirty: false }
current = inst
const tree = options.SettingsComponent({ api: { jsonStorage: store } })
const find = (node, label) => {
	if (!node || typeof node !== 'object') return null
	if (node.props?.label === label) return node
	for (const child of node.children ?? []) {
		const found = Array.isArray(child) ? child.map(c => find(c, label)).find(Boolean) : find(child, label)
		if (found) return found
	}
	return null
}
find(tree, 'Copy log')?.props?.onPress?.()
const log = board.captured || ''
const hasReason = log.includes('the stored one failed (session: 400') || log.includes('the stored one failed (session:')
const hasTimeout = log.includes('session: failed, session: timed out')
const alive = unhandled.length === 0
const madeTwo = posts >= 2

console.log(`${hasReason ? 'ok  ' : 'FAIL'} the log says why the stored session failed`)
console.log(`${madeTwo ? 'ok  ' : 'FAIL'} the remake was attempted (${posts} posts)`)
console.log(`${hasTimeout ? 'ok  ' : 'FAIL'} the hung request gave up and said so`)
console.log(`${alive ? 'ok  ' : 'FAIL'} nothing escaped as an unhandled rejection`)
if (log) console.log('--- log ---\n' + log)

cleanup?.()
const pass = hasReason && madeTwo && hasTimeout && alive && !threw
console.log(pass ? 'ALL PASS' : 'FAILED')
process.exit(pass ? 0 : 1)
