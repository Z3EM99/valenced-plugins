/*
 * Test (Message Bubbles), driven against a fake client.
 *
 * What is proven here:
 *
 *  1. the script loads with no client at all - nothing is read while the client evaluates it, which
 *     is the throw that makes the client disable a plugin and write it off;
 *  2. start() never throws, even on a client whose every module throws the moment it is read;
 *  3. the Custom Text Color scope is in the settings page, defaults to "My messages only", and the
 *     style the native half receives carries it: "mine" by default and "everyone" after choosing it.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync('js/index.js', 'utf8')
const unhandled = []
process.on('unhandledRejection', (reason) => unhandled.push(reason))
globalThis.plugin = (options) => options

const calls = []
const styles = []

// A very small React: hooks that persist across passes, and a re-render when a setter fires.
let hooks = []
let hookIndex = 0
let dirty = false

const React = {
	createElement: (type, props, ...children) => ({
		type,
		props: { ...(props ?? {}), children: children.length === 1 ? children[0] : children.length ? children : (props ?? {}).children },
	}),
	useState(initial) {
		const index = hookIndex++
		if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial
		return [
			hooks[index],
			(next) => {
				hooks[index] = typeof next === 'function' ? next(hooks[index]) : next
				dirty = true
			},
		]
	},
	useRef(value) {
		const index = hookIndex++
		if (!(index in hooks)) hooks[index] = { current: value ?? null }
		return hooks[index]
	},
	useMemo: (fn) => fn(),
	useCallback: (fn) => fn,
	useEffect: () => {},
	cloneElement: (element) => element,
	isValidElement: (value) => Boolean(value && value.props),
}

/** Renders until no setter fired during the pass, the way React would settle. */
function renderRoot(component, props) {
	let tree = null
	for (let pass = 0; pass < 12; pass++) {
		hookIndex = 0
		dirty = false
		tree = component(props)
		if (!dirty) return tree
	}
	return tree
}

const StyleSheet = { create: (value) => value, hairlineWidth: 1, flatten: (value) => value }
const ReactNative = {
	View: 'View',
	Text: 'Text',
	Pressable: 'Pressable',
	ScrollView: 'ScrollView',
	Switch: 'Switch',
	Image: 'Image',
	TextInput: 'TextInput',
	StyleSheet,
	PanResponder: { create: () => ({ panHandlers: {} }) },
	Dimensions: { get: () => ({ width: 411, height: 866 }) },
	processColor: (value) => value,
}
const ReactJSXRuntime = { Fragment: 'Fragment', jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) }
const Design = new Proxy({}, { get: (_target, prop) => (props) => ({ type: String(prop), props }) })

const storage = {
	cache: {},
	use: () => {},
	get: async () => undefined,
	set: async () => {},
}

function client() {
	return {
		react: { React, ReactNative, ReactJSXRuntime },
		modules: {
			native: {
				callNativeMethodSync: (method, args) => {
					calls.push([method, args])
					if (String(method).endsWith('.setStyle')) {
						try {
							styles.push(JSON.parse(args[0]))
						} catch (error) {
							throw new Error(`the style is not json: ${error?.message}`)
						}
					}
					return null
				},
			},
			finders: { getModules: () => {}, filters: { withProps: () => ({}) } },
		},
		discord: {
			flux: { Stores: {} },
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design },
			common: { tokens: {} },
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
		patcher: { instead: () => {}, after: () => {}, before: () => {} },
		plugins: { utils: { formatVersion: (value) => String(value ?? '') } },
	}
}

function evaluate(what) {
	let threw = null
	let exported = null
	try {
		exported = vm.runInThisContext(code, { filename: `test-message-bubbles-${what}.js` })
	} catch (error) {
		threw = error
	}
	if (threw) throw new Error(`the script threw while ${what}: ${threw?.message}`)
	return exported
}

function render(node) {
	if (!node || typeof node !== 'object') return node
	if (typeof node.type === 'function') {
		const props = node.props ?? {}
		if (node.type.prototype && typeof node.type.prototype.setState === 'function') {
			return render(new node.type(props).render())
		}
		return render(node.type(props))
	}
	return node
}

function collect(node, visit) {
	if (!node || typeof node !== 'object') return
	const drawn = render(node)
	if (drawn !== node) return collect(drawn, visit)
	visit(node)
	for (const child of node.children ?? []) collect(child, visit)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) collect(child, visit)
}

function texts(node) {
	const found = []
	collect(node, (item) => {
		if (item.type === 'Text') {
			const kids = item.props?.children
			for (const child of Array.isArray(kids) ? kids : [kids]) {
				if (typeof child === 'string' && child.trim()) found.push(child.trim())
			}
		}
	})
	return found
}

// 1. no client at all: the script must still evaluate
globalThis.valenced = undefined
const bare = evaluate('being evaluated with no client')
if (!bare?.default) throw new Error('no default export with no client')

// 2. a client that is up: start, and read the style it sends
globalThis.valenced = client()
const exported = evaluate('being evaluated')
const plugin = exported?.default
if (!plugin || typeof plugin.start !== 'function') throw new Error('no start')
let startThrew = null
try {
	plugin.start({ cleanup: () => {}, jsonStorage: storage })
} catch (error) {
	startThrew = error
}
if (startThrew) throw new Error(`start threw on a healthy client: ${startThrew?.message}`)

const firstStyle = styles[styles.length - 1]
if (!firstStyle) throw new Error('start sent no style')
if (firstStyle.textScope !== 'mine') throw new Error(`the default scope is ${firstStyle.textScope}`)

// 3. the settings page carries the scope, and choosing Everyone changes the style
if (typeof plugin.SettingsComponent !== 'function') throw new Error('no SettingsComponent')
let page = null
try {
	page = renderRoot(plugin.SettingsComponent, { api: storage })
} catch (error) {
	throw new Error(`the settings page threw: ${error?.message}`)
}
const lines = texts(page)
if (lines.length === 0) throw new Error('the settings page rendered nothing')
// The scope lives in the Custom Text Color sheet: open it the way a tap does.
let opened = 0
collect(page, (item) => {
	if (item.type === 'Pressable' && typeof item.props?.onPress === 'function' && texts(item).includes('Custom Text Color')) {
		item.props.onPress()
		opened += 1
	}
})
if (opened === 0) throw new Error('the Custom Text Color row is not pressable')
page = renderRoot(plugin.SettingsComponent, { api: storage })
const sheetLines = texts(page)
if (!sheetLines.includes('Applies to')) throw new Error(`no "Applies to" row: ${sheetLines.slice(0, 14).join(' | ')}`)
if (!sheetLines.includes('My messages only')) throw new Error('the default option is not on the page')
if (!sheetLines.includes('Everyone')) throw new Error('the Everyone option is not on the page')

const before = styles.length
let pressed = 0
collect(page, (item) => {
	if (item.type === 'Pressable' && typeof item.props?.onPress === 'function') {
		const label = texts(item).join(' ')
		if (label.includes('Everyone') && !label.includes('My messages only')) {
			item.props.onPress()
			pressed += 1
		}
	}
})
if (pressed === 0) throw new Error('the Everyone option is not pressable')
const afterChoice = styles[styles.length - 1]
if (styles.length === before) throw new Error('choosing Everyone sent no new style')
if (afterChoice.textScope !== 'everyone') throw new Error(`after choosing Everyone the style says ${afterChoice.textScope}`)

// 4. a client whose every module throws the moment it is read
const angry = () => {
	throw new Error('not up yet')
}
globalThis.valenced = {
	get react() {
		throw angry()
	},
	get modules() {
		throw angry()
	},
	get discord() {
		throw angry()
	},
	get externals() {
		throw angry()
	},
	get patcher() {
		throw angry()
	},
	get plugins() {
		throw angry()
	},
}
const hostile = evaluate('being evaluated on a hostile client')
if (!hostile?.default) throw new Error('no default export on a hostile client')
let hostileThrew = null
try {
	hostile.default.start({ cleanup: () => {}, jsonStorage: storage })
} catch (error) {
	hostileThrew = error
}
if (hostileThrew) throw new Error(`start threw on a hostile client: ${hostileThrew?.message}`)

if (unhandled.length > 0) throw new Error(`${unhandled.length} unhandled rejection(s): ${String(unhandled[0])}`)
console.log(
	`test-message-bubbles ok: the page drew ${lines.length} lines with the scope row, the style says textScope=${firstStyle.textScope} by default and ${afterChoice.textScope} after choosing Everyone, and the script loads and starts with no client and with a hostile one`,
)
process.exit(0)
