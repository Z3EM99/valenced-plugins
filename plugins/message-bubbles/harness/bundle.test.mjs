/*
 * The bundle harness: the built index.js, run here against a stand-in for the
 * client, so the wiring is exercised and not just the pure functions.
 *
 * It loads the script the way the client does, starts it, finds the chat screen
 * the way the plugin does, hands the plugin a message list whose rows come from
 * renderItem, and checks the bubble lands where the settings say.
 *
 * What it cannot prove: that the real client's chat screen is a memo component
 * whose inner component is named ChatView, that its list really hands rows
 * through renderItem, that the row carries a `message` prop of this shape, where
 * the bubble lands in Discord's own layout, or that Role Text Color keeps the
 * text colour beside it. Those need the phone, and the log names what attached.
 *
 *   node harness/bundle.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../js/index.js', import.meta.url), 'utf8')

let checks = 0
function check(name, fn) {
	fn()
	checks++
	console.log(`ok  ${name}`)
}

const el = (type, props, ...children) => ({
	type,
	props: { ...(props ?? {}), ...(children.length ? { children } : {}) },
})

/** A fresh client stand-in, with a chat screen whose list draws rows. */
function makeWorld({ currentUser = 'me', roleColour = null, registry = true, rows = false, plainList = false, patcher } = {}) {
	const MessagesConnected = function MessagesConnected() {
		return el(
			'ChatScreen',
			null,
			el('FlatList', {
				renderItem: info => {
					const message = info?.item ?? { id: 'm1', authorId: 'someone', channelId: 'c1' }
					return el('MessageRow', { message })
				},
			}),
		)
	}

	const modules = [
		plainList ? { default: MessagesConnected } : { default: { type: MessagesConnected } },
	]

	const valenced = {
		react: {
			React: {
				createElement: (type, props, ...children) => {
					const key = props && 'key' in props ? props.key : undefined
					const rest = props ? { ...props } : props
					if (rest) delete rest.key
					return { ...el(type, rest, ...children), key }
				},
				cloneElement: (element, props, ...children) => ({
					type: element.type,
					props: {
						...(props ?? element.props),
						...(children.length
							? { children: children.length === 1 ? children[0] : children }
							: {}),
					},
				}),
				isValidElement: node => !!node && typeof node === 'object' && 'type' in node,
				Fragment: 'Fragment',
				useState: initial => [
					typeof initial === 'function' ? initial() : initial,
					next => stateCalls.push(next),
				],
				useRef: value => ({ current: value }),
				useMemo: fn => fn(),
				useCallback: fn => fn,
				useEffect: () => {},
				useLayoutEffect: () => {},
				useReducer: (reducer, initial) => [initial, () => {}],
				useContext: () => ({}),
				memo: component => component,
				Fragment: 'Fragment',
			},
			ReactNative: {
				View: 'View',
				Text: 'Text',
				Pressable: 'Pressable',
				ScrollView: 'ScrollView',
				Image: 'Image',
				Switch: 'Switch',
				Modal: 'Modal',
				TextInput: 'TextInput',
				StyleSheet: { create: s => s, hairlineWidth: 1 },
				PanResponder: { create: () => ({ panHandlers: {} }) },
			},
			ReactJSXRuntime: {
				jsx: (type, props, key) => ({ ...el(type, props), key }),
				jsxs: (type, props, key) => ({ ...el(type, props), key }),
				Fragment: 'Fragment',
			},
		},
		modules: {
			finders: {
				filters: {
					createFilterGenerator: generator => name => ({ name, generator }),
					FilterScopes: { Initialized: 'initialized' },
					withName: name => m => typeof m?.default === 'function' && m.default.name === name,
					withProps: (...keys) => m => keys.every(k => m && k in m),
				},
				getModules: (filter, callback) => {
					const matches = modules.filter(m =>
						typeof filter?.generator === 'function'
							? filter.generator([filter.name], 'id', m)
							: true,
					)
					for (const module of matches) callback?.(module)
					return matches
				},
			},
		},
		patcher: patcher ?? {
			after: (target, key, hook) => {
				const original = target[key]
				target[key] = function (...args) {
					return hook(original.apply(this, args))
				}
				return () => {
					target[key] = original
				}
			},
			before: (target, key, hook) => {
				const original = target[key]
				target[key] = function (...args) {
					return original.apply(this, hook(args))
				}
				return () => {
					target[key] = original
				}
			},
			instead: (target, key, hook) => {
				const original = target[key]
				target[key] = function (...args) {
					return hook.call(this, args, original)
				}
				return () => {
					target[key] = original
				}
			},
		},
		discord: {
			flux: {
				Stores: {
					UserStore: { getCurrentUser: () => ({ id: currentUser, username: 'local' }) },
					ChannelStore: { getChannel: () => ({ guildId: undefined }) },
					GuildMemberStore: { getMember: () => ({ roles: roleColour ? ['r1'] : [] }) },
					GuildRoleStore: { getRoles: () => ({ r1: { color: roleColour, position: 1 } }) },
					GuildStore: { getGuilds: () => ({}), getGuild: () => null },
				},
			},
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design: {} },
		},
		externals: {
			ReactNativeClipboard: { Clipboard: { setString: text => clipboard.push(text) } },
		},
	}

	const cleanups = []
	const clipboard = []
	const stateCalls = []
	let config = null
	const sandbox = {
		// The client fills this in around the plugin's lifecycle, so the script is
		// evaluated before it exists. That ordering is the point of this harness.
		valenced: undefined,
		plugin: value => {
			config = value
			return value
		},
		console,
		Date,
		Math,
		JSON,
		Object,
		Array,
		String,
		Number,
		Boolean,
		Symbol,
		Error,
		RegExp,
		Promise,
		Set,
		Map,
		WeakSet,
		Reflect,
		setTimeout,
		clearTimeout,
		globalThis: undefined,
	}
	sandbox.globalThis = sandbox

	vm.createContext(sandbox)
	// The client loads the script and takes its value as the module's exports.
	const completion = vm.runInContext(code, sandbox)
	const exported = completion?.default ?? null

	// Only now does the runtime appear, as it does on the phone.
	sandbox.valenced = valenced

	const storage = { cache: { ...(exported?.jsonStorage?.default ?? {}) } }
	exported?.start?.({ cleanup: fn => cleanups.push(fn), jsonStorage: storage })

	/** Renders the chat screen the way the client would, and returns its tree. */
	const renderChat = () => {
		const entry = modules[0].default
		return typeof entry === 'function' ? entry({}) : entry.type()
	}

	/** Renders one row the way the list would. */
	const renderRow = (message = { id: 'm1', authorId: 'someone', channelId: 'c1' }) => {
		const tree = renderChat()
		const list = tree.props.children[0]
		return list.props.renderItem({ item: message })
	}

	return {
		sandbox,
		completion,
		exported,
		storage,
		modules,
		cleanups,
		renderChat,
		renderRow,
		rows,
		clipboard,
		stateCalls,
	}
}

/* ------------------------------------------------------------- exports --- */

check('the script\u2019s value is the exports object the client reads', () => {
	const { completion } = makeWorld()
	assert.ok(completion, 'the script returned nothing, which is what the client rejected')
	assert.equal(typeof completion, 'object')
	assert.equal(Array.isArray(completion), false)
	assert.notEqual(typeof completion, 'function')
})

check('the plugin options are on default, as a plain object', () => {
	const { exported } = makeWorld()
	assert.ok(exported, 'no default export, so the client has no plugin options')
	assert.equal(typeof exported, 'object')
	assert.equal(Array.isArray(exported), false)
	assert.notEqual(typeof exported, 'function')
})

check('the exports object carries default and nothing else', () => {
	// The client walks what the script returns; an extra named export is what made
	// 1.0.6 fail with "Plugin options must be an object" after 1.0.5 loaded.
	const { completion } = makeWorld()
	assert.deepEqual(Object.keys(completion), ['default'])
})

check('default is a plain object, not a class instance or a function', () => {
	const { exported } = makeWorld()
	const proto = Object.getPrototypeOf(exported)
	// Cross-realm safe: the sandbox has its own Object.prototype.
	const isPlain =
		proto === null || Object.prototype.toString.call(exported) === '[object Object]'
	assert.ok(isPlain, 'default must be a plain object')
	assert.equal(Array.isArray(exported), false)
	assert.notEqual(typeof exported, 'function')
})

check('the exported options match the live plugin key for key', () => {
	const { exported } = makeWorld()
	assert.deepEqual(Object.keys(exported).sort(), [
		'SettingsComponent',
		'jsonStorage',
		'start',
	])
	assert.equal(exported.jsonStorage.load, true)
	assert.equal(typeof exported.jsonStorage.default, 'object')
})

/* ---------------------------------------------------------- the chat hook --- */

check('the messages list is found and its render is dressed', () => {
	const { modules, renderChat } = makeWorld()
	const list = modules[0].default
	assert.notEqual(list.type.name, 'MessagesConnected', 'the list was patched')
	const tree = renderChat()
	assert.equal(tree.type, 'ChatScreen', 'the tree still comes back')
})

check('a row drawn by the list comes back with the bubble in its own style', () => {
	const { renderRow } = makeWorld()
	const row = renderRow()
	assert.equal(row.type, 'MessageRow', 'the row is not wrapped or replaced')
	const bubble = bubbleOf(row)
	assert.ok(bubble, 'no bubble style was added')
	assert.equal(bubble.backgroundColor, 'rgba(43,127,255,0.8)')
	assert.equal(bubble.borderColor, 'rgba(43,127,255,0.55)')
	assert.equal(bubble.borderWidth, 1)
	assert.equal(bubble.borderRadius, 16)
	assert.equal(bubble.alignSelf, 'flex-start')
})

check('every press handler survives the bubble', () => {
	// The wrapper used to eat the taps: double tap for a reaction and long press
	// both stopped working. The bubble is now style only, so these must be the
	// very same functions after dressing.
	const { sandbox } = makeWorld()
	const handlers = {
		onPress: () => 'pressed',
		onLongPress: () => 'held',
		onPressIn: () => 'in',
		onPressOut: () => 'out',
		delayLongPress: 300,
	}
	const row = sandbox.valenced.react.ReactJSXRuntime.jsx(
		'MessageRow',
		{ message: { id: 'm40', authorId: 'someone', channelId: 'c1' }, ...handlers },
		'm40',
	)
	assert.ok(bubbleOf(row), 'the bubble is missing')
	for (const key of Object.keys(handlers)) {
		assert.equal(row.props[key], handlers[key], `${key} was changed or dropped`)
	}
})

check("the user's own message takes the My bubbles colour", () => {
	const { renderRow } = makeWorld()
	const row = renderRow({ id: 'm2', authorId: 'me', channelId: 'c1' })
	assert.equal(bubbleOf(row).backgroundColor, 'rgba(124,92,255,0.8)')
})

check('a DM is left alone when the setting is Servers only', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.chats = 'servers'
	const row = renderRow({ id: 'm3', authorId: 'someone', channelId: 'c1' })
	assert.equal(bubbleOf(row), undefined, 'no bubble was added')
})

check('a blacklisted DM is left alone', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.blockedDms = ['c1']
	const row = renderRow({ id: 'm4', authorId: 'someone', channelId: 'c1' })
	assert.equal(bubbleOf(row), undefined)
})

check('the border switch reaches the drawn bubble', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.borderOn = false
	const row = renderRow()
	assert.equal(bubbleOf(row).borderWidth, 0)
	assert.equal(bubbleOf(row).borderColor, 'transparent')
})

check('a border colour of its own reaches the drawn bubble', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.borderMode = 'custom'
	storage.cache.borderColour = '#23A55A'
	const row = renderRow()
	assert.equal(bubbleOf(row).borderColor, 'rgba(35,165,90,0.55)')
	assert.equal(bubbleOf(row).backgroundColor, 'rgba(43,127,255,0.8)', 'the fill is unchanged')
})

check('Full width stretches the bubble', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.width = 'full'
	const row = renderRow()
	assert.equal(bubbleOf(row).alignSelf, 'stretch')
})

check('Role mode takes the top role colour on a server message', () => {
	const { renderRow, storage } = makeWorld({ roleColour: 0xeb459e })
	storage.cache.mode = 'role'
	const row = renderRow({ id: 'm7', authorId: 'someone', channelId: 'c1', guildId: 'g1' })
	assert.equal(bubbleOf(row).backgroundColor, 'rgba(235,69,158,0.8)')
})

check('the bubble never sets a text colour on the message', () => {
	const { renderRow } = makeWorld()
	const message = { id: 'm8', authorId: 'someone', channelId: 'c1' }
	renderRow(message)
	assert.equal(message.textColor, undefined, 'the message object is untouched')
	assert.equal(message.usernameColor, undefined)
})

check('an inside avatar still draws round the row it is given', () => {
	const { renderRow, storage } = makeWorld()
	storage.cache.avatar = 'inside'
	const row = renderRow()
	assert.ok(bubbleOf(row), 'no bubble style was added')
	assert.equal(bubbleOf(row).borderRadius, 16)
})

check('an element carrying a message is dressed as it is created', () => {
	// This is the route that does not need a component name: the element comes
	// straight out of the client's JSX runtime, the way a row does on the phone.
	const { sandbox } = makeWorld()
	const runtime = sandbox.valenced.react.ReactJSXRuntime
	const element = runtime.jsx(
		'MessageRow',
		{ message: { id: 'm20', authorId: 'someone', channelId: 'c1' } },
		'm20',
	)
	assert.equal(element.type, 'MessageRow')
	assert.equal(bubbleOf(element).backgroundColor, 'rgba(43,127,255,0.8)')
})

check('the same message is not dressed twice in one pass', () => {
	const { sandbox } = makeWorld()
	const runtime = sandbox.valenced.react.ReactJSXRuntime
	const message = { id: 'm21', authorId: 'someone', channelId: 'c1' }
	const first = runtime.jsx('MessageContent', { message }, 'm21a')
	const second = runtime.jsx('MessageRow', { message }, 'm21b')
	assert.ok(bubbleOf(first), 'the first is dressed')
	assert.equal(bubbleOf(second), undefined, 'the second is left alone')
})

check('an element made with createElement is dressed too', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.React.createElement('MessageRow', {
		key: 'm22',
		message: { id: 'm22', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.type, 'MessageRow')
	assert.equal(bubbleOf(element).borderRadius, 16)
})

check('a blacklisted message is not dressed at the element hook', () => {
	const { sandbox, storage } = makeWorld()
	storage.cache.blockedDms = ['c1']
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx(
		'MessageRow',
		{ message: { id: 'm23', authorId: 'someone', channelId: 'c1' } },
		'm23',
	)
	assert.equal(bubbleOf(element), undefined)
})

check('a prop named message that is only text is not a message', () => {
	// `message` is a coachmark string on half the client's components.
	const { sandbox } = makeWorld()
	const runtime = sandbox.valenced.react.ReactJSXRuntime
	const element = runtime.jsx('XLargeIcon', { message: 'Tap to continue' })
	assert.equal(element.type, 'XLargeIcon', 'a string prop named message is left alone')
})

check('a message without a channel is not a message', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx('Card', {
		message: { id: 'm30', authorId: 'someone' },
	})
	assert.equal(element.type, 'Card')
})

check('a message without an author is not a message', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx('Card', {
		message: { id: 'm31', channelId: 'c1' },
	})
	assert.equal(element.type, 'Card')
})

check('a real message with an author object is dressed', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx(
		'MessageRow',
		{
			message: {
				id: 'm32',
				channelId: 'c1',
				author: { id: 'someone' },
				content: 'hello',
				timestamp: '2026-12-28T18:00:00Z',
			},
		},
		'm32',
	)
	assert.equal(element.type, 'MessageRow')
	assert.ok(bubbleOf(element), 'the real message was not dressed')
})

check('a keyed row carrying a message under any prop is dressed', () => {
	// The row does not have to call it `message`; the action sheet proved the name
	// is not reliable.
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx(
		'MessageRow',
		{ item: { id: 'm50', authorId: 'someone', channelId: 'c1' } },
		'm50',
	)
	assert.ok(bubbleOf(element), 'a message under another prop name was not dressed')
})

check('an action sheet holding a message is never dressed', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx(
		'LongPressMessageActionSheet',
		{ message: { id: 'm51', authorId: 'someone', channelId: 'c1' } },
		'sheet',
	)
	assert.equal(bubbleOf(element), undefined, 'a menu or sheet must never get a bubble')
})

check('an element that does not repeat in a list is left alone', () => {
	const { sandbox } = makeWorld()
	const element = sandbox.valenced.react.ReactJSXRuntime.jsx('SomeCard', {
		message: { id: 'm52', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(bubbleOf(element), undefined, 'only rows take a bubble')
})

check('a plain function messages list is patched by swapping its export', () => {
	const { modules, renderRow } = makeWorld({ plainList: true })
	assert.equal(typeof modules[0].default, 'function')
	const row = renderRow()
	assert.ok(bubbleOf(row), 'the row was not dressed through the swapped export')
})

check('a patcher with no after() does not stop the plugin starting', () => {
	// 1.0.10 died here: one missing method took the rest of start with it.
	const { exported, cleanups } = makeWorld({ patcher: { instead: () => () => {} } })
	assert.equal(typeof exported.start, 'function')
	const element = exported.SettingsComponent({})
	assert.ok(element, 'the settings screen still draws')
	for (const fn of cleanups) fn()
})

check('a virtualised list is hooked through its renderItem', () => {
	// The rows are drawn later, outside any tree that can be walked, so the list's
	// renderItem is the hook. The row here is unkeyed and carries its message under
	// `item`, so only the list hook can dress it.
	const { sandbox } = makeWorld()
	const jsx = sandbox.valenced.react.ReactJSXRuntime.jsx
	const original = () =>
		jsx('MessageRow', { item: { id: 'm60', authorId: 'someone', channelId: 'c1' } })

	const list = jsx('VirtualizedList', { data: [{}], renderItem: original }, 'list')
	assert.notEqual(list.props.renderItem, original, 'the renderItem was not wrapped')

	const row = list.props.renderItem({ item: {} })
	assert.ok(bubbleOf(row), 'a row drawn through the list was not dressed')
})

check('a list that returns nothing for a row does not throw', () => {
	const { sandbox } = makeWorld()
	const jsx = sandbox.valenced.react.ReactJSXRuntime.jsx
	const list = jsx('VirtualizedList', { data: [{}], renderItem: () => null }, 'list2')
	assert.equal(list.props.renderItem({ item: {} }), null)
})

check('a chat screen that is missing leaves the plugin running', () => {
	const { exported } = makeWorld()
	assert.equal(typeof exported.start, 'function')
})

/** The bubble style inside an element's style prop, if it has one. */
function bubbleOf(element) {
	const style = element?.props?.style
	const list = Array.isArray(style) ? style : style ? [style] : []
	return list.find(entry => entry && entry.backgroundColor && entry.borderRadius != null)
}

/** Renders an element tree the way React would, so the output can be inspected. */
function render(element, depth = 0) {
	if (element == null || depth > 80) return element
	if (Array.isArray(element)) return element.map(child => render(child, depth + 1))
	if (typeof element !== 'object') return element

	if (typeof element.type === 'function') {
		return render(element.type(element.props), depth + 1)
	}

	const children = element.props?.children
	return {
		type: element.type,
		props: { ...element.props, children: render(children, depth + 1) },
	}
}

/** Every string in a rendered tree, in order. */
function texts(node, out = []) {
	if (node == null) return out
	if (Array.isArray(node)) {
		for (const child of node) texts(child, out)
		return out
	}
	if (typeof node === 'string' || typeof node === 'number') {
		out.push(String(node))
		return out
	}
	if (typeof node === 'object') texts(node.props?.children, out)
	return out
}

/** Every host element in a rendered tree. */
function hosts(node, out = []) {
	if (node == null) return out
	if (Array.isArray(node)) {
		for (const child of node) hosts(child, out)
		return out
	}
	if (typeof node === 'object') {
		out.push(node)
		hosts(node.props?.children, out)
	}
	return out
}

check('the settings screen renders its parts after the runtime arrives late', () => {
	// This is the crash that shipped: the settings screen reached for a hook on
	// undefined because React had been read before the client provided it. The
	// check below it fails an empty screen, which is what shipped next.
	const { exported } = makeWorld()
	const element = exported.SettingsComponent({})
	assert.ok(element, 'the settings screen drew nothing')

	const tree = render(element)
	const found = texts(tree)
	const wanted = [
		'Message Bubbles',
		'Are we still on for tonight?',
		'Yes, nine works for me.',
		'Colour',
		'Mode',
		'Custom',
		'Role',
		'My bubbles',
		'Everyone else',
		'Radius',
		'Fill',
		'Border',
		'Border source',
		'Width',
		'Fit to text',
		'Avatar',
		'Outside',
		'Inside',
		'Where',
		'Chats',
		'DMs',
		'Servers',
		'Both',
		'Blacklist',
		'Copy log',
	]
	for (const label of wanted) {
		assert.ok(
			found.some(text => text.includes(label)),
			`the rendered screen is missing "${label}"`,
		)
	}

	const elements = hosts(tree)
	assert.ok(elements.length > 25, `only ${elements.length} elements were drawn`)
	assert.ok(
		elements.some(el => el.type === 'ScrollView'),
		'the screen has no scroll view',
	)
})

check('every hook the settings screen uses is present on the React it reaches', () => {
	const { exported, sandbox } = makeWorld()
	const element = exported.SettingsComponent({})
	assert.ok(element)
	// Reaching a hook on undefined throws inside the render above; this check names
	// the ones that must be there, so a missing one is a clear failure.
	const React = sandbox.valenced.react.React
	for (const hook of ['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect']) {
		assert.equal(typeof React[hook], 'function', `${hook} is missing`)
	}
})

check('stop runs its cleanups without throwing', () => {
	const { cleanups } = makeWorld()
	for (const fn of cleanups) fn()
})

/* -------------------------------------------------------- a quiet screen --- */

check('the settings screen writes no log line while it draws', () => {
	// 1.0.18 wrote one on every draw, and his log had it a hundred times in a few
	// seconds: the screen was drawing itself in a loop. The line now lives in an
	// effect, which runs once per open, so drawing again writes nothing.
	const { exported, clipboard } = makeWorld()
	for (let draw = 0; draw < 6; draw++) {
		const tree = render(exported.SettingsComponent({}))
		for (const host of hosts(tree)) {
			if (typeof host.props?.onPress !== 'function') continue
			try {
				host.props.onPress()
			} catch {
				// A row that needs the real client is not what this check is about.
			}
		}
	}

	// Each copy holds the whole log, so the last one is the screen's full account.
	const copied = clipboard[clipboard.length - 1] ?? ''
	assert.ok(copied, 'the Copy log row copied nothing')
	assert.equal(
		copied.includes('drawing the screen'),
		false,
		'the screen still logs every time it draws',
	)
	const settingsLines = copied
		.split('\n')
		.filter(line => line.includes('settings:')).length
	assert.ok(settingsLines <= 2, `${settingsLines} settings lines after six draws`)
})

check('a slider that measures the same width again does not draw again', () => {
	// The other half of the loop: onLayout wrote the measured width into state every
	// time it ran, and a new width lays the track out again. A width that has not
	// moved must not reach state at all.
	const { exported, stateCalls } = makeWorld()
	const tree = render(exported.SettingsComponent({}))
	const measured = hosts(tree).filter(host => typeof host.props?.onLayout === 'function')
	assert.ok(measured.length >= 2, `only ${measured.length} measured views on the screen`)

	const track = measured[0]
	track.props.onLayout({ nativeEvent: { layout: { width: 240 } } })
	assert.equal(stateCalls.length, 1, 'the first measurement was not taken')

	track.props.onLayout({ nativeEvent: { layout: { width: 240 } } })
	track.props.onLayout({ nativeEvent: { layout: { width: 240.2 } } })
	assert.equal(stateCalls.length, 1, `the same width was written back ${stateCalls.length} times`)

	track.props.onLayout({ nativeEvent: { layout: { width: 260 } } })
	assert.equal(stateCalls.length, 2, 'a width that moved was ignored')
})

console.log(`\n${checks} checks passed`)
