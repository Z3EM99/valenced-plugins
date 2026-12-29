/*
 * Renders the settings component with a small hook runtime and fails if it does
 * not settle. This is the test that was missing when 1.1.2 looped on his phone.
 */
import { readFileSync } from 'node:fs'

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
	},
	components: { Page: 'Page', TableRowAssetIcon: 'Icon' },
	externals: { ReactNativeClipboard: { Clipboard: { setString: () => {}, getString: () => '' } } },
}

const options = eval(readFileSync('js/index.js', 'utf8'))
const Component = options.default.SettingsComponent

const store = {
	cache: {},
	loaded: true,
	use() {},
	async get() {
		return {}
	},
	async set(value, replace) {
		store.cache = replace ? value : { ...store.cache, ...value }
	},
	subscribe(callback) {
		store.subscriber = callback
		return () => {}
	},
}

const props = { api: { jsonStorage: store } }
const inst = { hooks: [], effects: [], i: 0, dirty: false }
let renders = 0
let tree = null

const pass = () => {
	current = inst
	inst.i = 0
	inst.dirty = false
	tree = Component(props)
	renders++
	const pending = inst.effects
	inst.effects = []
	for (const fn of pending) fn()
}

let looped = false
const settle = () => {
	while (inst.dirty) {
		if (renders > 30) {
			looped = true
			return
		}
		pass()
	}
}

pass()
settle()
const afterMount = renders
console.log(looped ? `FAIL loop on mount (${renders})` : `ok   mounted in ${afterMount} renders`)

// A parent re-render, which is all it took on his phone.
inst.dirty = true
settle()
console.log(looped ? `FAIL loop on a parent render (${renders})` : `ok   settled after a parent render (${renders})`)

// The storage telling the page something changed, which happens whenever the
// plugin writes.
store.subscriber?.({ sessionToken: 'session-1' }, 1)
settle()
console.log(looped ? `FAIL loop on a storage change (${renders})` : `ok   settled after a storage change (${renders})`)

// And the page opened a second time.
renders = 0
inst.hooks = []
inst.effects = []
pass()
settle()
console.log(looped ? `FAIL loop on a second mount (${renders})` : `ok   second mount settled (${renders})`)

console.log(looped ? 'FAILED' : 'ALL PASS')
process.exit(looped ? 1 : 0)
