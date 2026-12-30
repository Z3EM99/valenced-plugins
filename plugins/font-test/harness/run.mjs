/*
 * Font Test, driven against a fake client.
 *
 * Two things are proven here: the page draws with a client that is up, and the script survives a
 * client that is not - a module missing, or throwing the moment it is read. A script that throws
 * while the client evaluates it, or in start, is a plugin the client disables and saves off, which
 * is the reload bug he reported.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync('index.js', 'utf8')
const unhandled = []
process.on('unhandledRejection', (reason) => unhandled.push(reason))

const Design = new Proxy({}, { get: (_target, prop) => (props) => ({ type: String(prop), props }) })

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
	Switch: 'Switch',
	Text: 'Text',
	TextInput: 'TextInput',
	View: 'View',
	StyleSheet: { create: (value) => value, hairlineWidth: 1 },
}
const ReactJSXRuntime = { Fragment: 'Fragment', jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) }
const Page = (props) => props?.children ?? null

globalThis.plugin = (options) => options

const nativeCalls = []
function client(overrides = {}) {
	return {
		react: { React, ReactNative, ReactJSXRuntime },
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
		...overrides,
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

// 1. a client that is up: the page draws
globalThis.valenced = client()
const exported = evaluate('being evaluated')
const plugin = exported?.default
if (!plugin) throw new Error('no default export')
if (typeof plugin.SettingsComponent !== 'function') throw new Error('no SettingsComponent')

let page = null
try {
	page = plugin.SettingsComponent({ api: { jsonStorage: { cache: {}, use: () => {}, set: async () => {} } } })
} catch (error) {
	throw new Error(`the settings page threw on a healthy client: ${error?.message}`)
}
const labels = []
walk(page, (text) => labels.push(text))
if (labels.length === 0) throw new Error('the settings page rendered nothing')
if (!labels.some((line) => line.includes('Font'))) throw new Error(`the page does not name itself: ${labels.slice(0, 5).join(' | ')}`)
if (nativeCalls.length === 0) throw new Error('the page never asked the native side for a font family')

// 2. a client that is not up: every module missing, or throwing the moment it is read
const angry = () => {
	throw new Error('not up yet')
}
globalThis.valenced = {
	get react() {
		throw new Error('react is not up yet')
	},
	get components() {
		throw new Error('the components are not up yet')
	},
	discord: {
		get flux() {
			throw new Error('the stores are not up yet')
		},
	},
	modules: {
		get native() {
			throw new Error('the bridge is not up yet')
		},
	},
	plugins: {
		get constants() {
			throw new Error('the constants are not up yet')
		},
	},
}
const hostile = evaluate('being evaluated on a hostile client')
const hostilePlugin = hostile?.default
if (!hostilePlugin) throw new Error('no default export on a hostile client')
if (typeof hostilePlugin.SettingsComponent !== 'function') throw new Error('no SettingsComponent on a hostile client')

// 3. a client with no modules at all
globalThis.valenced = {}
const empty = evaluate('being evaluated with no modules')
if (!empty?.default) throw new Error('no default export with no modules')

if (unhandled.length > 0) throw new Error(`${unhandled.length} unhandled rejection(s): ${String(unhandled[0])}`)
console.log(`font-test ok: the page drew ${labels.length} lines and asked for a font family ${nativeCalls.length} time(s); it survives a client whose modules throw or are missing`)
process.exit(0)
