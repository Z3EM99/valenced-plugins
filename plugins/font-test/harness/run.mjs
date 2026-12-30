/*
 * Font Test, driven against a fake client.
 *
 * Three things are proven here:
 *
 *  1. the page draws with a client that is up, and still asks the native side for its font families;
 *  2. nothing reads the client's modules while the script is being evaluated - the client loads the
 *     script before its jsx runtime exists, so a read there freezes undefined for good;
 *  3. a client whose modules throw on read, or that has no modules at all, does not take the script
 *     down: a throw while the client is evaluating the script is a plugin it disables and saves off.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync('index.js', 'utf8')
const unhandled = []
process.on('unhandledRejection', (reason) => unhandled.push(reason))
globalThis.plugin = (options) => options

class Component {
	constructor(props) {
		this.props = props ?? {}
		this.state = {}
	}
	setState(next) {
		this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) }
	}
}

const React = { Component, useMemo: (fn) => fn(), useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}] }
const ReactNative = {
	Image: 'Image',
	Pressable: 'Pressable',
	ScrollView: 'ScrollView',
	Text: 'Text',
	TextInput: 'TextInput',
	View: 'View',
	StyleSheet: { create: (value) => value, hairlineWidth: 1 },
}
const ReactJSXRuntime = { Fragment: 'Fragment', jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) }
const Page = (props) => props?.children ?? null

const nativeCalls = []
let runtimeReads = 0
let runtimeValue

/** A client that is up, with the jsx runtime behind a getter that counts every read. */
function client() {
	const react = { React, ReactNative }
	Object.defineProperty(react, 'ReactJSXRuntime', {
		get() {
			runtimeReads += 1
			return runtimeValue
		},
	})
	return {
		react,
		components: { Page },
		discord: { flux: { Stores: { UserStore: { getCurrentUser: () => ({ username: 'me' }) } } } },
		modules: {
			native: {
				callNativeMethodSync: (method, args) => {
					nativeCalls.push([method, args])
					return null
				},
			},
		},
		plugins: { constants: { pluginDistDirFor: (id) => `/data/${id}` } },
	}
}

function evaluate(what) {
	let threw = null
	let exported = null
	try {
		exported = vm.runInThisContext(code, { filename: `font-test-${what}.js` })
	} catch (error) {
		threw = error
	}
	if (threw) throw new Error(`the script threw while ${what}: ${threw?.message}`)
	return exported
}

/** Draws a node the way React would: function components get called, class ones get rendered. */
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

function walk(node, onText) {
	if (!node || typeof node !== 'object') return
	const drawn = render(node)
	if (drawn !== node) return walk(drawn, onText)
	if (node.type === 'Text') {
		const kids = node.props?.children
		for (const child of Array.isArray(kids) ? kids : [kids]) {
			if (typeof child === 'string' && child.trim()) onText(child.trim())
		}
	}
	for (const child of node.children ?? []) walk(child, onText)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walk(child, onText)
}

function drawPage(plugin) {
	let page = null
	try {
		page = plugin.SettingsComponent({ api: { jsonStorage: { cache: {}, use: () => {}, set: async () => {} } } })
	} catch (error) {
		throw new Error(`the settings page threw: ${error?.message}`)
	}
	const labels = []
	walk(page, (text) => labels.push(text))
	return labels
}

// 1. the script loads before the jsx runtime exists, which is how the client does it
globalThis.valenced = client()
const exported = evaluate('being evaluated')
const plugin = exported?.default
if (!plugin) throw new Error('no default export')
if (typeof plugin.SettingsComponent !== 'function') throw new Error('no SettingsComponent')
if (runtimeReads !== 0) throw new Error(`the jsx runtime was read ${runtimeReads} time(s) while the script was loading`)

// 2. the runtime arrives, and the page draws
runtimeValue = ReactJSXRuntime
const labels = drawPage(plugin)
if (runtimeReads === 0) throw new Error('the page never read the jsx runtime')
if (labels.length === 0) throw new Error('the settings page rendered nothing')
if (!labels.some((line) => line.includes('Font'))) throw new Error(`the page does not name itself: ${labels.slice(0, 5).join(' | ')}`)
if (nativeCalls.length === 0) throw new Error('the page never asked the native side for a font family')

// 3. a client whose modules all throw the moment they are read
const angry = () => {
	throw new Error('not up yet')
}
globalThis.valenced = {
	get react() {
		throw angry()
	},
	get components() {
		throw angry()
	},
	discord: {
		get flux() {
			throw angry()
		},
	},
	modules: {
		get native() {
			throw angry()
		},
	},
	plugins: {
		get constants() {
			throw angry()
		},
	},
}
const hostile = evaluate('being evaluated on a hostile client')
if (!hostile?.default) throw new Error('no default export on a hostile client')
if (typeof hostile.default.SettingsComponent !== 'function') throw new Error('no SettingsComponent on a hostile client')

// 4. a client with no modules at all: the page still has to build, plain
globalThis.valenced = {}
const empty = evaluate('being evaluated with no modules')
if (!empty?.default) throw new Error('no default export with no modules')
const emptyLabels = drawPage(empty.default)
if (emptyLabels.length !== 0) throw new Error(`a page with no client drew ${emptyLabels.length} lines`)

if (unhandled.length > 0) throw new Error(`${unhandled.length} unhandled rejection(s): ${String(unhandled[0])}`)
console.log(
	`font-test ok: the script loaded with no jsx runtime and drew ${labels.length} lines once it arrived, asking for a font family ${nativeCalls.length} time(s); it survives a client whose modules throw and one with no modules at all`,
)
process.exit(0)
