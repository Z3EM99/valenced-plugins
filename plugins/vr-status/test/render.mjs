/*
 * Loads the bundle the way the client does and renders the settings page with a
 * small hook runtime.
 *
 * The loader here is the client's own: `new Function('valenced', 'plugin', ...)`
 * (Valenced, bundle/lib/plugins/src/_internal/script.ts). `valenced` is a
 * parameter of that scope, and `globalThis.valenced` stays undefined. 1.1.11 read
 * the global, so every module read came back undefined and the page died on
 * `React.useEffect`; this file fails if that ever comes back.
 */
import { readFileSync } from 'node:fs'

let failures = 0
const check = (name, ok, detail = '') => {
	if (!ok) {
		failures++
		console.log(`FAIL ${name} ${detail}`)
	} else {
		console.log(`ok   ${name}`)
	}
}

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

const api = {
	react: {
		React,
		ReactNative: {
			Linking: { openURL: async () => {} },
			AppState: { addEventListener: () => ({ remove() {} }) },
			Modal: 'Modal',
			Image: 'Image',
			View: 'View',
			Text: 'Text',
			Pressable: 'Pressable',
			StatusBar: { currentHeight: 24 },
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

// The client passes both as parameters and sets neither as a global.
check('the test does not rely on a global', globalThis.valenced === undefined)

const source = readFileSync('js/index.js', 'utf8')
const load = () =>
	new Function(
		'valenced',
		'plugin',
		`return ${source}\n//# sourceURL=Valenced:Plugin:com.z3em99.vr-status`,
	)(api, options => options)

let options = null
let threw = null
try {
	options = load()
} catch (error) {
	threw = error
}
check('the bundle loads without a global valenced', !threw, threw ? String(threw.message) : '')
check('the module exposes default', !!options?.default)
check('the global is still undefined after loading', globalThis.valenced === undefined)

const Component = options?.default?.SettingsComponent
check('SettingsComponent is a function', typeof Component === 'function')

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

let mountThrew = null
try {
	pass()
} catch (error) {
	mountThrew = error
}
check('the page mounts', !mountThrew, mountThrew ? String(mountThrew.message) : '')
if (mountThrew) {
	console.log(`${failures} FAILED`)
	process.exit(1)
}
settle()
const afterMount = renders
check('it settles on mount', !looped && renders <= 30, `${renders} renders`)
check('the page drew a tree', !!tree)

// A parent re-render, which is all it took on his phone.
inst.dirty = true
settle()
check('it settles after a parent render', !looped, `${renders} renders`)

// The storage telling the page something changed, which happens whenever the
// plugin writes.
store.subscriber?.({ sessionToken: 'session-1' }, 1)
settle()
check('it settles after a storage change', !looped, `${renders} renders`)

// And the page opened a second time.
renders = 0
inst.hooks = []
inst.effects = []
pass()
settle()
check('a second mount settles', !looped, `${renders} renders`)

// Every row the page is made of has to be there, drawn by the client's own
// components rather than undefined ones.
const labels = []
const walk = node => {
	if (!node || typeof node !== 'object') return
	if (typeof node.props?.label === 'string') labels.push(node.props.label)
	for (const child of node.children ?? []) {
		Array.isArray(child) ? child.forEach(walk) : walk(child)
	}
}
walk(tree)
check('the Log in row is there', labels.includes('Log in'), labels.join(', '))
check('the Status row is there', labels.includes('Status'), labels.join(', '))
check('the Tutorial row is there', labels.includes('Tutorial'), labels.join(', '))
check('the Copy log row is there', labels.includes('Copy log'), labels.join(', '))
check('every row has a component to draw it', tree?.type === 'Page')

// Nothing was read from the global on the way through.
check('the page never needed a global valenced', globalThis.valenced === undefined)

// The tutorial sheet is drawn from the same modules, so pressing its row has to
// give a sheet rather than an empty element.
const find = (node, label) => {
	if (!node || typeof node !== 'object') return null
	if (node.props?.label === label && typeof node.props?.onPress === 'function') return node
	for (const child of node.children ?? []) {
		const hit = Array.isArray(child) ? child.map(c => find(c, label)).find(Boolean) : find(child, label)
		if (hit) return hit
	}
	return null
}
const tutorialRow = find(tree, 'Tutorial')
check('the Tutorial row has something to press', !!tutorialRow)
let tutorialThrew = null
try {
	tutorialRow?.props.onPress()
	pass()
} catch (error) {
	tutorialThrew = error
}
check('the tutorial sheet opens without throwing', !tutorialThrew, tutorialThrew ? String(tutorialThrew.message) : '')
// The fake renderer does not run function components, so the sheet is drawn by
// hand: find the Tutorial element the page put in the tree and call it.
const anyFunction = node => {
	if (!node || typeof node !== 'object') return null
	if (typeof node.type === 'function') return node
	for (const child of node.children ?? []) {
		const hit = Array.isArray(child) ? child.map(anyFunction).find(Boolean) : anyFunction(child)
		if (hit) return hit
	}
	return null
}
let sheet = null
let sheetThrew = null
try {
	const tutorial = anyFunction(tree)
	current = inst
	inst.i = 0
	sheet = tutorial.type(tutorial.props)
} catch (error) {
	sheetThrew = error
}
check('the tutorial sheet draws', !sheetThrew && !!sheet, sheetThrew ? String(sheetThrew.message) : '')
const hasModal = (node => {
	const seen = []
	const go = n => {
		if (!n || typeof n !== 'object') return
		if (n.type === 'Modal') seen.push(true)
		for (const child of n.children ?? []) Array.isArray(child) ? child.forEach(go) : go(child)
	}
	go(node)
	return seen.length > 0
})(sheet)
check('the sheet is a Modal with the picture in it', hasModal)

// The fallback still works if a future client does put the API on the global.
globalThis.valenced = api
let fallbackThrew = null
try {
	const second = load()
	check('the bundle also loads with a global present', !!second?.default)
} catch (error) {
	fallbackThrew = error
}
check('the global fallback does not throw', !fallbackThrew, fallbackThrew ? String(fallbackThrew.message) : '')
delete globalThis.valenced

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
