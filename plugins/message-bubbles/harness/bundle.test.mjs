/*
 * The bundle harness: the built index.js, run here against a stand-in for the
 * client, so the wiring is exercised and not just the pure functions.
 *
 * Since 1.1.0 the plugin draws nothing itself. The bubble is painted by the jar
 * beside the script, which hooks the Android message view, so what this harness
 * checks is the contract between the two halves: the exact native method names,
 * the shape of the style JSON, when it is sent, when it is cleared, and that the
 * settings screen keeps drawing without a loop.
 *
 * What it cannot prove: that the jar's hook matches this client's MessageView, that
 * the view it paints is the message body, or that a bubble appears at all. Those
 * need the phone, and the jar's own failure mode is a start error naming
 * "MessageView.setMessage not found".
 *
 *   node harness/bundle.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../js/index.js', import.meta.url), 'utf8')
const manifest = JSON.parse(
	readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'),
)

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

/** A fresh client stand-in, with the native bridge recording what JS sends it. */
function makeWorld({
	nativeBridge = true,
	saved = {},
	nativeImpl,
	version = '9.9.9',
	mineMode = null,
	noUserStore = false,
	userStore,
	noFinders = false,
} = {}) {
	const nativeCalls = []

	/** The chat list's row builder, as the client has one. */
	class RowManager {
		generate(args) {
			return {
				type: 1,
				message: {
					id: 'm-row',
					authorId: 'a1',
					channelId: 'c1',
					guildId: 'g1',
					roleColor: 0xff0000,
					textColor: 0xdbdee1,
				},
			}
		}
	}

	const finderModules = [{ default: RowManager }]

	const finders = noFinders
		? undefined
		: {
				getModules: (filter, callback) => {
					for (const module of finderModules) {
						try {
							if (filter(module)) callback(module)
						} catch {
							// A filter that cannot read a module skips it, as the client's does.
						}
					}
					return () => {}
				},
				filters: {
					withName:
						name => module =>
							(typeof module?.default === 'function' &&
								module.default.name === name) ||
							(typeof module === 'function' && module.name === name),
				},
			}

	const modules = {
		finders,
		native: nativeBridge
			? {
					callNativeMethodSync:
						nativeImpl ??
						((name, args) => {
							nativeCalls.push({ name, args })
							return name === 'com.z3em99.message-bubbles.mineMode' ? mineMode : null
						}),
				}
			: {},
	}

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
		modules,
		patcher: {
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
					UserStore:
						userStore ??
						(noUserStore
							? undefined
							: { getCurrentUser: () => ({ id: 'me', username: 'local' }) }),
					ChannelStore: { getChannel: () => ({ guildId: undefined }) },
					GuildMemberStore: { getMember: () => ({ roles: [] }) },
					GuildRoleStore: { getRoles: () => ({}) },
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

	const storage = {
		cache: { ...(exported?.jsonStorage?.default ?? {}), ...saved },
	}
	exported?.start?.({
		cleanup: fn => cleanups.push(fn),
		jsonStorage: storage,
		plugin:
			version === null
				? undefined
				: { manifest: { version: { nums: version.split('.').map(Number) } } },
	})

	return {
		sandbox,
		completion,
		exported,
		storage,
		modules,
		finderModules,
		cleanups,
		nativeCalls,
		clipboard,
		stateCalls,
		config,
	}
}

/** Every element in a rendered tree. */
function hosts(node, out = []) {
	if (Array.isArray(node)) {
		for (const child of node) hosts(child, out)
		return out
	}
	if (typeof node === 'object' && node) {
		out.push(node)
		hosts(node.props?.children, out)
	}
	return out
}

/** Every piece of text in a rendered tree. */
function texts(node, out = []) {
	if (typeof node === 'string' || typeof node === 'number') {
		out.push(String(node))
		return out
	}
	if (Array.isArray(node)) {
		for (const child of node) texts(child, out)
		return out
	}
	if (typeof node === 'object' && node) texts(node.props?.children, out)
	return out
}

/**
 * Draws a tree the way React would: every component element is called with its
 * props, so the strings a screen shows exist to be read. Hooks are plain calls in
 * this stand-in, which is enough to see what a draw produces.
 */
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

/* ------------------------------------------------------------- exports --- */

check('the script\u2019s value is the exports object the client reads', () => {
	const { completion } = makeWorld()
	assert.ok(completion, 'the script returned nothing, which is what the client rejected')
	assert.equal(typeof completion, 'object')
	assert.equal(Array.isArray(completion), false)
	assert.notEqual(typeof completion, 'function')
})

check('the exports object carries default and nothing else', () => {
	// The client walks what the script returns; an extra named export is what made
	// 1.0.6 fail with "Plugin options must be an object" after 1.0.5 loaded.
	const { completion } = makeWorld()
	assert.deepEqual(Object.keys(completion), ['default'])
})

check('default is a plain object with the three keys the client reads', () => {
	const { exported } = makeWorld()
	const proto = Object.getPrototypeOf(exported)
	const isPlain =
		proto === null || Object.prototype.toString.call(exported) === '[object Object]'
	assert.ok(isPlain, 'default must be a plain object')
	assert.deepEqual(Object.keys(exported).sort(), [
		'SettingsComponent',
		'jsonStorage',
		'start',
	])
	assert.equal(exported.jsonStorage.load, true)
	assert.equal(typeof exported.jsonStorage.default, 'object')
})

/* ------------------------------------------------------------ the version --- */

/** Every line the log holds, read the way a user would: through Copy log. */
function logAfterStart(world) {
	const tree = render(world.exported.SettingsComponent({}))
	for (const host of hosts(tree)) {
		if (typeof host.props?.onPress !== 'function') continue
		// The role row toggles a setting when pressed; this helper only wants the rows
		// that do something harmless, like copying the log.
		if (texts(host).includes('Role text colour')) continue
		try {
			host.props.onPress()
		} catch {
			// Rows that need the real client are not what this is about.
		}
	}
	return world.clipboard[world.clipboard.length - 1] ?? ''
}

check('the start line names the version the client loaded', () => {
	// 1.2.0 shipped with "1.1.0" written into the log, so an updated install looked
	// stale and the user was told to update again. The version comes from the
	// manifest the client hands the plugin, never from a string in the script.
	const world = makeWorld({ version: '4.5.6' })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('Message Bubbles 4.5.6 started'),
		`the log does not name 4.5.6: ${copied.split('\n')[0]}`,
	)
})

check('a client that hands no manifest still names the build', () => {
	// 1.2.2 said "version unknown" on his phone because the client hands the version
	// over as { nums: [...] }, not a string. Whatever the client does, the script was
	// built from a manifest, and that is the version it names.
	const world = makeWorld({ version: null })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes(`Message Bubbles ${manifest.version} started`),
		`the log does not name ${manifest.version}: ${copied.split('\n')[0]}`,
	)
})

check('the version object the client really hands over is read', () => {
	// The shape from the client's own types: PluginVersion is { nums: number[] }.
	const world = makeWorld({ version: '3.4.5' })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('Message Bubbles 3.4.5 started'),
		`a { nums } version was not read: ${copied.split('\n')[0]}`,
	)
})

check('the version baked into the script is the one in the manifest', () => {
	// The script carries its own version on purpose, so it can never fail to name a
	// build. It is generated from manifest.json by build.mjs, and this check is what
	// keeps the two from drifting apart: a manifest bumped without a rebuild fails.
	assert.ok(
		code.includes(manifest.version),
		`the built script does not carry ${manifest.version}; rebuild it`,
	)
	const found = code.match(/\b\d+\.\d+\.\d+\b/g) ?? []
	assert.deepEqual(
		[...new Set(found)],
		[manifest.version],
		`the script names a version that is not the manifest's: ${found.join(', ')}`,
	)
})

/* -------------------------------------------------------- the jar's API --- */

const SET_STYLE = 'com.z3em99.message-bubbles.setStyle'
const CLEAR = 'com.z3em99.message-bubbles.clear'

const callsTo = (nativeCalls, name) => nativeCalls.filter(call => call.name === name)

check('start hands the jar the saved style, once', () => {
	const { nativeCalls } = makeWorld()
	const styles = callsTo(nativeCalls, SET_STYLE)
	assert.equal(styles.length, 1, `${styles.length} style calls at start`)
	assert.equal(styles[0].args.length, 1, 'setStyle takes one argument')
})

check('the style is the JSON the jar parses', () => {
	const { nativeCalls } = makeWorld()
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.deepEqual(Object.keys(style).sort(), [
		'avatarInside',
		'border',
		'color',
		'enabled',
		'fill',
		'meId',
		'mineColor',
		'mineGradient',
		'othersGradient',
		'padding',
		'paddingY',
		'radius',
		'roleColor',
		'strokeColor',
		'strokeWidth',
		'textColor',
		'textCustomColor',
		'textRoleColor',
	])
	assert.equal(style.enabled, true)
	assert.equal(style.color, '#2B7FFF', "everyone else's bubble")
	assert.equal(style.mineColor, '#7C5CFF', 'his own bubble, which a jar may not read yet')
	assert.equal(style.radius, 16)
	assert.equal(style.strokeWidth, 0)
	assert.equal(style.strokeColor, '#00000000', 'no border means a transparent one')
	assert.equal(style.padding, 8, 'the jar needs room inside the bubble for the text')
})

check('the signed-in user goes with the style, so my messages can differ', () => {
	// The jar reported "current user id NOT reachable", so JS supplies it. The world's
	// UserStore answers with id "me", as the client's does.
	const { nativeCalls } = makeWorld()
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.meId, 'me')
})

check('the meId log names the path that answered', () => {
	// 1.2.9 asked UserStore.getCurrentUser alone and his client did not answer, so the
	// id went out empty and nothing said why. The path is named now.
	const world = makeWorld()
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('bubble: meId from UserStore.getCurrentUser'),
		`the log does not name the path: ${copied}`,
	)
})

check('a client that answers on another path still finds the id', () => {
	// The next build may not have getCurrentUser at all. Any of the paths working is
	// enough, and the log says which one.
	const world = makeWorld({ userStore: { getMe: () => ({ id: 'me2' }) } })
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.meId, 'me2')
	const copied = logAfterStart(world)
	assert.ok(copied.includes('bubble: meId from UserStore.getMe'), copied)
})

check('a user object with no id is reported with its keys', () => {
	// So the next build reads the right field instead of guessing again.
	const world = makeWorld({
		userStore: { getCurrentUser: () => ({ userId: 42, name: 'local' }) },
	})
	const copied = logAfterStart(world)
	assert.ok(copied.includes('bubble: meId user without an id'), copied)
	assert.ok(copied.includes('userId'), 'the keys of the user object are not in the log')
})

check('a client with no user store sends an empty id rather than guessing', () => {
	// A build of the client without that store must still send a style, with the id
	// empty, so the jar falls back to one colour instead of comparing against junk.
	const { sandbox, exported, nativeCalls } = makeWorld({ noUserStore: true })
	assert.equal(sandbox.valenced.discord.flux.Stores.UserStore, undefined)
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.meId, '')
	assert.ok(exported.SettingsComponent({}), 'the screen drew nothing')
})

check('the saved colour, radius and border width are what is sent', () => {
	const { nativeCalls } = makeWorld({
		saved: {
			mine: '#FF0000',
			others: '#00FF00',
			radius: 22,
			borderWidth: 2,
			borderColour: '#FFFFFF',
		},
	})
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.color, '#00FF00')
	assert.equal(style.mineColor, '#FF0000')
	assert.equal(style.radius, 22)
	assert.equal(style.strokeWidth, 2)
	assert.equal(style.strokeColor, '#FFFFFF')
})

check('a bubble that is off clears instead of drawing', () => {
	const { nativeCalls } = makeWorld({ saved: { bubbleOn: false } })
	assert.equal(callsTo(nativeCalls, SET_STYLE).length, 0, 'a style was sent while off')
	const clears = callsTo(nativeCalls, CLEAR)
	assert.equal(clears.length, 1)
	assert.equal(clears[0].args.length, 0, 'clear takes no arguments')
})

check('stop takes the bubble off', () => {
	const { cleanups, nativeCalls } = makeWorld()
	for (const fn of cleanups) fn()
	const last = nativeCalls[nativeCalls.length - 1]
	assert.equal(last.name, CLEAR, 'stop did not clear the bubble')
})

check('a client with no native bridge still starts', () => {
	// A Valenced build without the bridge must not take the settings screen with it.
	const { nativeCalls, exported } = makeWorld({ nativeBridge: false })
	assert.equal(nativeCalls.length, 0)
	assert.equal(typeof exported.start, 'function')
	assert.ok(exported.SettingsComponent({}), 'the settings screen drew nothing')
})

check('a native call that throws does not stop start', () => {
	// A jar that fails to register its method must not take the plugin, or the
	// settings screen, down with it.
	const { exported, clipboard } = makeWorld({
		nativeImpl: () => {
			throw new Error('native method missing')
		},
	})
	const tree = render(exported.SettingsComponent({}))
	assert.ok(tree, 'the settings screen drew nothing')
	for (const host of hosts(tree)) {
		if (typeof host.props?.onPress !== 'function') continue
		try {
			host.props.onPress()
		} catch {
			// Rows that need the real client are not what this check is about.
		}
	}
	const copied = clipboard[clipboard.length - 1] ?? ''
	assert.ok(
		copied.includes('native style failed'),
		'the failure was not written to the log',
	)
})

/* --------------------------------------------------------- the settings --- */

check('the settings screen draws the four controls the jar has', () => {
	const { exported } = makeWorld()
	const tree = render(exported.SettingsComponent({}))
	const found = texts(tree)
	for (const label of [
		'Message Bubbles',
		'Bubble',
		'My messages',
		"Other people's",
		'Radius',
		'Border width',
		'Border colour',
		'Fill transparency',
		'Border transparency',
		'Padding',
		'Text',
		'Role text colour',
		'Custom text colour',
		'Copy log',
	]) {
		assert.ok(
			found.some(text => text.includes(label)),
			`the rendered screen is missing "${label}"`,
		)
	}
	const elements = hosts(tree)
	assert.ok(elements.length > 15, `only ${elements.length} elements were drawn`)
	assert.ok(elements.some(node => node.type === 'ScrollView'), 'no scroll view')
})

check('changing a setting sends the new style to the jar', () => {
	const { exported, nativeCalls } = makeWorld()
	const tree = exported.SettingsComponent({})
	const border = hosts(tree).find(node => node.props?.label === 'Border width')
	assert.ok(border, 'the border width slider is not on the screen')

	border.props.onChange(3)

	const last = nativeCalls[nativeCalls.length - 1]
	assert.equal(last.name, SET_STYLE, 'a change did not reach the jar')
	const style = JSON.parse(last.args[0])
	assert.equal(style.strokeWidth, 3)
	assert.equal(style.strokeColor, '#FFFFFF')
})

check('every row on the screen reaches the jar', () => {
	// He has said he hates a control that does nothing, so each slider is driven and
	// its value has to arrive in the style JSON the jar parses.
	const { exported, nativeCalls } = makeWorld()
	const tree = exported.SettingsComponent({})
	const rowFor = label => hosts(tree).find(node => node.props?.label === label)

	for (const [label, value, key] of [
		['Radius', 20, 'radius'],
		['Border width', 3, 'strokeWidth'],
		['Padding', 12, 'padding'],
		['Fill transparency', 35, 'fill'],
		['Border transparency', 70, 'border'],
	]) {
		const row = rowFor(label)
		assert.ok(row, `${label} is not on the screen`)
		const before = nativeCalls.length
		row.props.onChange(value)
		assert.equal(nativeCalls.length, before + 1, `${label} did not reach the jar`)
		const style = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
		assert.equal(style[key], value, `${label} sent ${style[key]}`)
	}

	for (const label of ['My messages', "Other people's", 'Border colour']) {
		assert.ok(rowFor(label), `${label} is not on the screen`)
	}

	// The bubble has no role option at all; the text role switch appears only because
	// the row hook attached in this world.
	assert.equal(rowFor('Bubble colour'), undefined, 'the bubble role dropdown is back')
	const quiet = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(quiet.roleColor, false)

	const rolePress = tree =>
		hosts(tree).find(
			node =>
				typeof node.props?.onPress === 'function' &&
				texts(node).includes('Role text colour'),
		)

	const switches = label => {
		const row = hosts(tree).find(node => node.props?.label === label)
		assert.ok(row, `${label} is not on the screen`)
		const toggle = hosts(row).find(node => typeof node.props?.onValueChange === 'function')
		assert.ok(toggle, `${label} has no switch`)
		return toggle
	}

	switches('Custom text colour').props.onValueChange(true)
	const textStyle = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
	assert.equal(textStyle.textCustomColor, true)

	// The role row is a press row, not a switch: a switch on this client reports its
	// state back on redraw, which had this row flipping once a second on his phone.
	rolePress(tree).props.onPress()
	const roleText = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
	assert.equal(roleText.textRoleColor, true)

	// The avatar-inside toggle is gone: the jar accepts the key and ignores it, and he
	// does not accept a control that does nothing.
	assert.equal(rowFor('Avatar inside bubble'), undefined, 'the avatar-inside toggle is back')

	// A colour picked on the wheel is applied to the row it was opened from; with no
	// row open it lands on the other people's colour, which is the one the jar draws
	// today.
	const wheel = hosts(tree).find(node => typeof node.props?.onPick === 'function')
	assert.ok(wheel, 'there is no colour wheel')
	wheel.props.onPick('#123456')
	const style = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
	assert.equal(style.color, '#123456')
})

check('the row builder colours a message when the role switch is on', () => {
	// The ported route: RowManager.generate builds every chat row, and the message's
	// textColor is one field on it. With the bubble off there is no pill for the jar
	// to paint, so this hook owns the text colour.
	const world = makeWorld({ saved: { textRoleColor: true, bubbleOn: false } })
	const Rows = world.finderModules[0].default
	const row = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(row.message.textColor, 0xff0000, 'the row was not coloured')

	// With the switch off the row is handed back exactly as the client built it.
	const off = makeWorld({ saved: { bubbleOn: false } })
	const RowsOff = off.finderModules[0].default
	const untouched = new RowsOff().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(untouched.message.textColor, 0xdbdee1)
})

check('a bubbled row keeps the text colour for the jar, so one side owns it', () => {
	// The jar paints the pill and the text on it, so it is the only side that can pick
	// a colour readable against that pill. This hook writes nothing while the bubble is
	// on, which is what keeps his own colour plugin and this plugin from fighting.
	const world = makeWorld({ saved: { textRoleColor: true, bubbleOn: true } })
	const Rows = world.finderModules[0].default
	const row = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(
		row.message.textColor,
		0xdbdee1,
		'JS painted the text on a bubbled row, where the jar owns it',
	)

	// The switch still reaches the jar, which is what tells it to paint role text.
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.textRoleColor, true, 'the jar was not told about role text')
})

check('a role switch that cannot attach says so instead of pretending', () => {
	// His rule: no control that does nothing. The row stays, because it is the switch
	// that turns the hook on, and it says the hook is not attached, with the reason in
	// the log and on the row.
	const world = makeWorld({ noFinders: true, saved: { textRoleColor: true } })
	const tree = world.exported.SettingsComponent({})
	const rows = hosts(tree).filter(
		node =>
			typeof node.props?.onPress === 'function' &&
			texts(node).includes('Role text colour'),
	)
	assert.equal(rows.length, 1, 'the role row is missing from the screen')
	assert.ok(
		texts(render(tree)).some(line => line.includes('the row hook is not attached')),
		`the row does not say the hook is missing: ${texts(render(tree)).join(' | ')}`,
	)

	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('role text: the module finders are not reachable'),
		`the log does not say why: ${copied}`,
	)
})

check('with the role switch off nothing is attached to the row builder', () => {
	// 1.2.11 put the hook on every row whether the switch was on or off, and his chat
	// got slower for a colour he had turned off. Off means nothing is there at all.
	const world = makeWorld()
	const Rows = world.finderModules[0].default
	const row = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(row.message.textColor, 0xdbdee1, 'a row was touched with the switch off')

	const copied = logAfterStart(world)
	assert.equal(
		copied.includes('role text: message rows follow'),
		false,
		`a hook was attached with the switch off: ${copied}`,
	)
})

check('the thirteen styles are on the screen, above the two colour pickers', () => {
	const world = makeWorld()
	const tree = render(world.exported.SettingsComponent({}))
	const flat = hosts(tree)
	const names = [
		'Default',
		'Graphite',
		'Cyberpunk',
		'Mango',
		'Pulse',
		'Energy',
		'Aurora',
		'Tide',
		'Plum',
		'Saffron',
		'Forest',
		'Rose',
		'Indigo',
	]
	const where = label =>
		flat.findIndex(node => texts(node).includes(label) && node.type === 'Text')
	const mine = where('My messages')
	assert.ok(mine > 0, 'the colour pickers are not on the screen')
	for (const name of names) {
		const at = where(name)
		assert.ok(at > 0, `the style "${name}" is not on the screen`)
		assert.ok(at < mine, `the style "${name}" is below the colour pickers`)
	}
})

check('picking a style sets both colours and sends its stops', () => {
	const world = makeWorld()
	const tree = world.exported.SettingsComponent({})
	const aurora = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Aurora'),
	)
	assert.ok(aurora, 'Aurora is not on the screen')
	aurora.props.onPress()

	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.mineColor, '#3B82F6', 'his own colour did not take the style')
	assert.equal(style.color, '#3B82F6', 'the other people colour did not take the style')
	assert.deepEqual(style.mineGradient, ['#3B82F6', '#8B5CF6'], 'the stops did not reach the jar')
	assert.equal(world.storage.cache.preset, 'aurora', 'the style was not saved')

	// A solid style sets one colour and no stops.
	const mango = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Mango'),
	)
	assert.ok(mango, 'Mango is not on the screen')
	mango.props.onPress()
	const solid = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(solid.mineColor, '#F59E0B')
	assert.deepEqual(solid.mineGradient, [])
})

check('the gradient keys the jar reads are arrays of hex, and empty for a solid style', () => {
	// 0.12.0 reads mineGradient, othersGradient and fillAngle under these exact names. A
	// solid style must send empty arrays rather than no key, or the jar can read a stale
	// gradient left over from the style before.
	for (const [preset, expected] of [
		['aurora', ['#3B82F6', '#8B5CF6']],
		['tide', ['#14B8A6', '#3B82F6']],
		['cyberpunk', ['#7C3AED', '#EC4899']],
		['mango', []],
		['default', []],
	]) {
		const world = makeWorld({ saved: { preset } })
		const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
		for (const key of ['mineGradient', 'othersGradient']) {
			assert.ok(Array.isArray(style[key]), `${key} is not an array for ${preset}`)
			assert.deepEqual(style[key], expected, `${key} for ${preset}`)
			for (const stop of style[key]) assert.match(stop, /^#[0-9A-F]{6}$/)
		}
	}
})

check('picking a colour by hand takes the style off', () => {
	// The strip must never claim a style the bubbles are not showing.
	const world = makeWorld({ saved: { preset: 'aurora' } })
	const tree = world.exported.SettingsComponent({})
	const wheel = hosts(tree).find(node => typeof node.props?.onPick === 'function')
	assert.ok(wheel, 'there is no colour wheel')
	wheel.props.onPick('#123456')

	assert.equal(world.storage.cache.preset, '', 'the style stayed selected after a colour was picked')
	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.color, '#123456')
	assert.deepEqual(style.mineGradient, [], 'the gradient stayed after the style came off')
})

check('the preview draws a gradient style as a gradient', () => {
	const strips = world => {
		const tree = render(world.exported.SettingsComponent({}))
		return hosts(tree)
			.map(node => node.props?.style)
			.filter(style => style && style.position === 'absolute' && style.flexDirection === 'row')
	}
	const gradient = strips(makeWorld({ saved: { preset: 'aurora' } }))
	assert.ok(gradient.length >= 1, 'the preview draws no gradient')
	const stops = hosts(
		render(makeWorld({ saved: { preset: 'aurora' } }).exported.SettingsComponent({})),
	).filter(node => typeof node.props?.style?.flex === 'number' && node.props?.style?.backgroundColor)
	assert.ok(stops.length >= 12, `the preview drew ${stops.length} gradient strips`)
	const colours = new Set(stops.map(node => node.props.style.backgroundColor))
	assert.ok(colours.size > 6, 'the gradient strips are all one colour')

	const solid = strips(makeWorld({ saved: { preset: 'mango' } }))
	assert.equal(solid.length, 0, 'a solid style drew a gradient')
})

check('the log says which two colours went out, and whether the jar has an id', () => {
	// "Every bubble is the other people's colour" has two causes that look the same in
	// the chat: the two saved colours are equal, or the jar has no id to compare an
	// author against. One line tells them apart.
	const world = makeWorld({
		saved: { mine: '#FF3382', others: '#2B7FFF' },
		userStore: { getCurrentUser: () => ({ id: 'me-123' }) },
	})
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('colours mine #FF3382 others #2B7FFF, meId me-123'),
		`the log does not say the two colours: ${copied}`,
	)

	const blind = makeWorld({ saved: { mine: '#FF3382', others: '#2B7FFF' }, noUserStore: true })
	assert.ok(
		logAfterStart(blind).includes('colours mine #FF3382 others #2B7FFF, meId none'),
		'a missing id is not named in the colours line',
	)
})

check('two equal colours are called out on the screen', () => {
	// If both saved colours are the same, no bubble can look different, and that is said
	// on the screen instead of leaving him to work it out from the chat.
	const same = makeWorld({ saved: { mine: '#FF3382', others: '#FF3382' } })
	assert.ok(
		texts(render(same.exported.SettingsComponent({}))).some(line =>
			line.includes('Both colours are the same'),
		),
		'two equal colours are not called out',
	)

	const different = makeWorld({ saved: { mine: '#FF3382', others: '#2B7FFF' } })
	assert.equal(
		texts(render(different.exported.SettingsComponent({}))).some(line =>
			line.includes('Both colours are the same'),
		),
		false,
		'the hint shows when the colours differ',
	)
})

check('writing the value that is already saved does nothing at all', () => {
	// 1.2.17 sent every event through the settings write, and on his phone that redrew
	// the screen once a second for values that were already saved. A write that changes
	// nothing must not touch storage, the jar, or the screen.
	const world = makeWorld()
	const tree = world.exported.SettingsComponent({})
	const radius = hosts(tree).find(node => node.props?.label === 'Radius')
	assert.ok(radius, 'the radius row is not on the screen')
	const before = world.nativeCalls.length
	const drawsBefore = world.stateCalls.length

	for (let i = 0; i < 5; i++) radius.props.onChange(16) // 16 is what is already saved

	assert.equal(world.nativeCalls.length, before, 'an unchanged value was sent to the jar')
	assert.equal(world.stateCalls.length, drawsBefore, 'an unchanged value redrew the screen')
})

check('the hook moves once for the switch, not once per event', () => {
	// The flapping in his 1.2.17 log: six attach and detach pairs in six seconds. The
	// hook follows the saved switch now and ignores everything else.
	const world = makeWorld({ saved: { textRoleColor: true, bubbleOn: false } })
	const tree = world.exported.SettingsComponent({})
	const radius = hosts(tree).find(node => node.props?.label === 'Radius')
	for (let i = 0; i < 4; i++) radius.props.onChange(20 + i)

	const copied = logAfterStart(world)
	const attaches = copied.split('role text: message rows follow').length - 1
	assert.equal(attaches, 1, `the hook attached ${attaches} times for one switch`)
	assert.equal(copied.includes('role text: the row hook is off'), false, 'the hook came off by itself')
})

check('the role switch attaches the row hook and takes it off again', () => {
	const world = makeWorld({ saved: { bubbleOn: false } })
	const tree = world.exported.SettingsComponent({})
	const roleRowNode = hosts(tree).find(
		node =>
			typeof node.props?.onPress === 'function' &&
			texts(node).includes('Role text colour'),
	)
	assert.ok(roleRowNode, 'the role row is not on the screen')
	const toggle = roleRowNode

	const Rows = world.finderModules[0].default

	toggle.props.onPress()
	const coloured = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(coloured.message.textColor, 0xff0000, 'turning the switch on did not attach the hook')

	toggle.props.onPress()
	const plain = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(
		plain.message.textColor,
		0xdbdee1,
		'turning the switch off left the hook on the row builder',
	)

	toggle.props.onPress()
	const again = new Rows().generate({ rowType: 1, message: { id: 'x' } })
	assert.equal(again.message.textColor, 0xff0000, 'turning the switch back on did not reattach')
})

check('the preview shows my colour, their colour, the padding and the avatar inside', () => {
	// He said the preview does not reflect some settings: the avatar-inside option was
	// read from a field that no longer exists, and the padding was fixed at 10/6.
	const world = makeWorld({
		saved: {
			mine: '#FF0000',
			others: '#00FF00',
			fill: 0,
			padding: 14,
			avatarInside: true,
			bubbleOn: true,
		},
	})
	const tree = render(world.exported.SettingsComponent({}))
	const bubbles = hosts(tree)
		.map(node => node.props?.style)
		.filter(
			style =>
				style &&
				typeof style === 'object' &&
				'paddingHorizontal' in style &&
				typeof style.backgroundColor === 'string' &&
				style.backgroundColor.startsWith('rgba('),
		)

	assert.equal(bubbles.length, 2, 'the preview does not draw two bubbles')
	const fills = bubbles.map(style => style.backgroundColor)
	assert.ok(
		fills.includes('rgba(255,0,0,1)'),
		`my message did not take my colour: ${JSON.stringify(fills)}`,
	)
	assert.ok(
		fills.includes('rgba(0,255,0,1)'),
		`the other message did not take their colour: ${JSON.stringify(fills)}`,
	)
	for (const style of bubbles) {
		assert.equal(style.paddingHorizontal, 14, 'the preview padding does not follow the setting')
	}

	// The avatar always stays outside the pill, because the jar draws it outside however
	// the key is set: a stored avatarInside true must not move it in the preview either.
	const previewRows = worldTree =>
		hosts(render(worldTree.exported.SettingsComponent({}))).filter(
			node => node.props?.style?.flexDirection === 'row' && node.props?.style?.gap === 8,
		)
	for (const world of [makeWorld({ saved: { avatarInside: true } }), makeWorld()]) {
		const rows = previewRows(world)
		assert.equal(rows.length, 2, 'the preview does not draw two message rows')
		for (const row of rows) {
			assert.equal(row.props.children.length, 2, 'the preview moved the avatar inside the pill')
		}
	}
})

check('the preview draws the pill with the vertical padding it sends the jar', () => {
	// One rule, both halves: the style sends paddingY and the preview uses the same number,
	// so a moved Padding slider cannot make the preview and the phone disagree.
	for (const padding of [4, 8, 16]) {
		const world = makeWorld({ saved: { padding, bubbleOn: true, fill: 0 } })
		const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
		const bubbles = hosts(render(world.exported.SettingsComponent({})))
			.map(node => node.props?.style)
			.filter(
				style =>
					style &&
					typeof style === 'object' &&
					'paddingVertical' in style &&
					typeof style.backgroundColor === 'string' &&
					style.backgroundColor.startsWith('rgba('),
			)
		assert.equal(bubbles.length, 2, `the preview drew ${bubbles.length} bubbles for padding ${padding}`)
		for (const bubble of bubbles) {
			assert.equal(bubble.paddingHorizontal, padding, 'the horizontal padding is not the slider')
			assert.equal(bubble.paddingVertical, style.paddingY, 'the preview vertical is not what the jar is sent')
		}
	}
})

check('the preview folds the pill around the text, whatever storage says', () => {
	// The jar has no width setting: it folds the pill around the text. An old storage
	// that still says the bubble is full width used to stretch the preview, which is
	// the shape he saw and not the shape his phone draws.
	for (const width of ['full', 'fit', undefined]) {
		const world = makeWorld({ saved: width ? { width } : {} })
		const bubbles = hosts(render(world.exported.SettingsComponent({})))
			.map(node => node.props?.style)
			.filter(
				style =>
					style &&
					typeof style === 'object' &&
					'paddingHorizontal' in style &&
					typeof style.backgroundColor === 'string' &&
					style.backgroundColor.startsWith('rgba('),
			)
		assert.equal(bubbles.length, 2, `the preview drew ${bubbles.length} bubbles for width ${width}`)
		for (const style of bubbles) {
			assert.equal(style.alignSelf, 'flex-start', `the pill stretched for width ${width}`)
		}
	}
})

check('switching the bubble off clears it on the phone', () => {
	const { exported, nativeCalls } = makeWorld()
	const tree = exported.SettingsComponent({})
	const toggle = hosts(tree).find(node => typeof node.props?.onValueChange === 'function')
	assert.ok(toggle, 'there is no switch to turn the bubble off')

	toggle.props.onValueChange(false)

	const last = nativeCalls[nativeCalls.length - 1]
	assert.equal(last.name, CLEAR, 'turning the bubble off did not clear it')
})

check('the preview shows the custom text colour when it is on', () => {
	// He asked to see the text colour in the preview block, not only on a message.
	const findText = (world, words) =>
		hosts(render(world.exported.SettingsComponent({}))).find(
			node =>
				node.type === 'Text' &&
				JSON.stringify(node.props?.children) === JSON.stringify([words]),
		)

	// The same colour saved both ways, so the only difference is the switch.
	const off = findText(
		makeWorld({ saved: { textCustomColor: false, textColor: '#FF0000' } }),
		'Are we still on for tonight?',
	)
	assert.ok(off, 'the preview text is not on the screen')
	const offStyle = Array.isArray(off.props.style) ? off.props.style : [off.props.style]
	assert.equal(
		offStyle.some(style => style && style.color === '#FF0000'),
		false,
		'the preview took the text colour with the switch off',
	)

	const on = findText(
		makeWorld({ saved: { textCustomColor: true, textColor: '#FF0000' } }),
		'Are we still on for tonight?',
	)
	assert.ok(on, 'the preview text is not on the screen')
	const onStyle = Array.isArray(on.props.style) ? on.props.style : [on.props.style]
	assert.ok(
		onStyle.some(style => style && style.color === '#FF0000'),
		`the preview did not take the text colour: ${JSON.stringify(onStyle)}`,
	)
})

check('every hook the settings screen uses is present on the React it reaches', () => {
	const { exported, sandbox } = makeWorld()
	assert.ok(exported.SettingsComponent({}))
	const React = sandbox.valenced.react.React
	for (const hook of ['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect']) {
		assert.equal(typeof React[hook], 'function', `${hook} is missing`)
	}
})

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

	const copied = clipboard[clipboard.length - 1] ?? ''
	assert.ok(copied, 'the Copy log row copied nothing')
	assert.equal(
		copied.includes('drawing the screen'),
		false,
		'the screen still logs every time it draws',
	)
	const settingsLines = copied.split('\n').filter(line => line.includes('settings:')).length
	assert.ok(settingsLines <= 2, `${settingsLines} settings lines after six draws`)
})

check('nothing on the screen measures itself into state', () => {
	// 1.2.5 still drew 31 times in one open: a slider wrote its measured width into
	// state, a new width laid the track out again, and round it went. The width is a
	// ref now and the wheel has a fixed size, so a layout pass writes nothing.
	const { exported, stateCalls } = makeWorld()
	const tree = render(exported.SettingsComponent({}))
	const measured = hosts(tree).filter(host => typeof host.props?.onLayout === 'function')

	for (const host of measured) {
		for (let pass = 0; pass < 3; pass++) {
			host.props.onLayout({ nativeEvent: { layout: { width: 240 + pass } } })
		}
	}

	assert.equal(
		stateCalls.length,
		0,
		`a layout pass wrote state ${stateCalls.length} times`,
	)
})

check('the mine mode is asked for and logged', () => {
	// The jar logs its own "mine:" line on the Android side, where this log cannot
	// see it. JS asks for it and writes one line, so the answer reaches a log we can
	// actually read.
	const world = makeWorld({ mineMode: 'user' })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('bubble: mine mode user'),
		`the mine mode was not logged: ${copied}`,
	)
	assert.ok(
		world.nativeCalls.some(call => call.name === 'com.z3em99.message-bubbles.mineMode'),
		'the mine mode method was never called',
	)
})

check('a jar with no mine mode says unknown, once', () => {
	const world = makeWorld()
	const copied = logAfterStart(world)
	const lines = copied.split('\n').filter(line => line.includes('mine mode'))
	assert.equal(lines.length, 1, `${lines.length} mine mode lines`)
	assert.ok(lines[0].includes('bubble: mine mode unknown'), lines[0])
})

// The meId retry is the one thing here that needs the clock, so it runs last and waits.
{
	let looks = 0
	const world = makeWorld({
		userStore: {
			getCurrentUser: () => {
				looks += 1
				return looks === 1 ? null : { id: 'me-late' }
			},
		},
	})
	await new Promise(resolve => setTimeout(resolve, 700))
	const sends = callsTo(world.nativeCalls, SET_STYLE)
	const late = sends.length > 1 ? JSON.parse(sends[1].args[0]) : null
	assert.ok(late, 'the style was never sent again after the id arrived')
	assert.equal(late.meId, 'me-late', 'the late id never reached the jar')
	assert.ok(
		logAfterStart(world).includes('bubble: meId from UserStore.getCurrentUser'),
		'the log does not say where the late id came from',
	)
	checks++
	console.log('ok  the id is retried within the first second, not after seven')
}

check('stop runs its cleanups without throwing', () => {
	const { cleanups } = makeWorld()
	for (const fn of cleanups) fn()
})

console.log(`\n${checks} checks passed`)
