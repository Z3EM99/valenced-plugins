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
/** Checks that wait on a promise: the picture check asks a server before it applies. */
const waiting = []
const failures = []

function check(name, fn) {
	const result = fn()
	if (result && typeof result.then === 'function') {
		waiting.push(
			result.then(
				() => {
					checks++
					console.log(`ok  ${name}`)
				},
				error => {
					failures.push({ name, error })
				},
			),
		)
		return
	}
	checks++
	console.log(`ok  ${name}`)
}

/** Lets the bundle's promise chain finish: the picture check asks before it applies. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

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
	echoControls = false,
	lateStart = false,
	storageLoaded = true,
	lateSaved = null,
	hasRequireReload = true,
	requireReloadThrows = false,
	status = 'bubble status: binds=12 dressed=10 bare~=2 pushes=2 revived=2 rechecks=0 rejects[] bindExits[] bodyField=content bodySample=\'hi there\' strings=ok recycler=ok attachListener=ok',
	statusImpl,
} = {}) {
	const nativeCalls = []

	/** The chat list's row builder, as the client has one. */
	class RowManager {
		generate(args) {
			if (args?.row) return args.row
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
							if (name === 'com.z3em99.test.mineMode') return mineMode
							if (name === 'com.z3em99.test.status') {
								if (statusImpl) return statusImpl()
								return status
							}
							return null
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
				Slider: echoControls
					? function EchoSlider(props) {
							// Same client, same habit: a slider reports its value back when the
							// screen redraws.
							echoes.n += 1
							props?.onChange?.(props?.value)
							return { type: 'Slider', props }
						}
					: 'Slider',
				Switch: echoControls
					? function EchoSwitch(props) {
							// His client reports a switch's state back when the screen redraws,
							// which is what turned one draw into one write, one style send and
							// another draw. This is that client.
							echoes.n += 1
							props?.onValueChange?.(!props?.value)
							return { type: 'Switch', props }
						}
					: 'Switch',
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
			// The client's design system. Transparent Chat draws its sliders with this one
			// and so does this plugin now; the stub records what it is handed.
			design: {
				Design: {
					Slider: function ClientSlider(props) {
						clientSliders.push(props)
						return { type: 'ClientSlider', props }
					},
				},
			},
		},
		externals: {
			ReactNativeClipboard: { Clipboard: { setString: text => clipboard.push(text) } },
		},
	}

	const cleanups = []
	/** Every props object the client's own slider was drawn with. */
	const clientSliders = []
	const clipboard = []
	const stateCalls = []
	const echoes = { n: 0 }
	const timers = []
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
		// Timers the script sets are recorded, not run: a check decides when time passes.
		setTimeout: (fn, ms) => {
			const timer = { fn, ms, cleared: false }
			timers.push(timer)
			return timer
		},
		clearTimeout: timer => {
			if (timer) timer.cleared = true
		},
		globalThis: undefined,
	}
	sandbox.globalThis = sandbox

	vm.createContext(sandbox)
	// The client loads the script and takes its value as the module's exports.
	const completion = vm.runInContext(code, sandbox)
	const exported = completion?.default ?? null

	// Only now does the runtime appear, as it does on the phone.
	sandbox.valenced = valenced

	// The client's storage, modelled as it really is: a cache in memory, and a `set`
	// that is the only thing that writes the file. A storage with nothing but a cache
	// is what let 1.2.53 look saved and come back default.
	const storage = {
		cache: { ...(exported?.jsonStorage?.default ?? {}), ...saved },
		loaded: storageLoaded,
		writes: [],
		set(value, replace) {
			this.cache = replace ? value : { ...this.cache, ...value }
			this.writes.push(value)
			return Promise.resolve()
		},
	}
	if (!storageLoaded && lateSaved) {
		storage.get = () => {
			storage.cache = { ...(exported?.jsonStorage?.default ?? {}), ...lateSaved }
			storage.loaded = true
			return Promise.resolve(storage.cache)
		}
	}
	const manifest =
		version === null ? undefined : { version: { nums: version.split('.').map(Number) } }
	// The client's own reload flow: a late start asks through this, and the client
	// is what draws the prompt. A client without it has no flow to ask.
	const reloads = []
	const pluginThis = {
		manifest,
		startedLate: lateStart,
		...(hasRequireReload
			? {
					requireReload: () => {
						reloads.push(true)
						if (requireReloadThrows) throw new Error('no reload here')
					},
				}
			: {}),
	}
	exported?.start?.call(pluginThis, {
		cleanup: fn => cleanups.push(fn),
		jsonStorage: storage,
		plugin: manifest ? { manifest } : undefined,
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
		clientSliders,
		echoes,
		timers,
		config,
		reloads,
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

/**
 * The screen as it looks after the client has drawn it once.
 *
 * The script resolves the client's components the first time it draws, so the very
 * first tree is a placeholder; the second is the screen a person sees.
 */
function screen(world) {
	render(world.exported.SettingsComponent({}))
	return render(world.exported.SettingsComponent({}))
}

/**
 * The nodes of the preview card only, before the first section heading.
 *
 * The screen now previews every style in its swatch too, so a check about the
 * preview has to say where the preview ends, or a swatch's ramp is counted as one.
 */
function previewNodes(world) {
	const flat = hosts(render(world.exported.SettingsComponent({})))
	const at = flat.findIndex(node => {
		const words = texts(node)
		return words.length === 1 && words[0] === 'Colour'
	})
	return at > 0 ? flat.slice(0, at) : flat
}

/** The style of an element as one object: the script passes arrays of them. */
function styleOf(node) {
	const style = node?.props?.style
	if (!style) return {}
	const list = Array.isArray(style) ? style : [style]
	const out = {}
	for (const item of list) {
		if (!item) continue
		if (Array.isArray(item)) Object.assign(out, styleOf({ props: { style: item } }))
		else Object.assign(out, item)
	}
	return out
}

/** The bands of a gradient: each pinned to its own left edge and running to the end. */
function bandsIn(nodes) {
	return nodes.filter(node => {
		const style = node.props?.style
		return (
			style &&
			style.position === 'absolute' &&
			style.right === 0 &&
			typeof style.left === 'string' &&
			style.left.endsWith('%') &&
			typeof style.backgroundColor === 'string'
		)
	})
}

/**
 * Lets time pass for the timers the script set, the way the phone would.
 *
 * A ceiling keeps the plugin's own second look - the 900 ms re-dress - out of a check
 * that only wants the frame a change waits for.
 */
function runTimers(world, upTo = Number.POSITIVE_INFINITY) {
	for (const timer of world.timers) {
		if (!timer.cleared && timer.ms <= upTo) timer.fn()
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
	// One row does this: Copy log. Pressing every row on the screen, as this used to,
	// changed settings on the way and pushed a style for each of them.
	const tree = render(world.exported.SettingsComponent({}))
	const copy = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Copy log'),
	)
	assert.ok(copy, 'the Copy log row is not on the screen')
	copy.props.onPress()
	return world.clipboard[world.clipboard.length - 1] ?? ''
}

check('the start line names the version the client loaded', () => {
	// 1.2.0 shipped with "1.1.0" written into the log, so an updated install looked
	// stale and the user was told to update again. The version comes from the
	// manifest the client hands the plugin, never from a string in the script.
	const world = makeWorld({ version: '4.5.6' })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('test 4.5.6 started'),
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
		copied.includes(`test ${manifest.version} started`),
		`the log does not name ${manifest.version}: ${copied.split('\n')[0]}`,
	)
})

check('the version object the client really hands over is read', () => {
	// The shape from the client's own types: PluginVersion is { nums: number[] }.
	const world = makeWorld({ version: '3.4.5' })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('test 3.4.5 started'),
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

const SET_STYLE = 'com.z3em99.test.setStyle'
const CLEAR = 'com.z3em99.test.clear'
const NOTE_ROWS = 'com.z3em99.test.noteRows'

const callsTo = (nativeCalls, name) => nativeCalls.filter(call => call.name === name)

check('start hands the jar the saved style, once', () => {
	const { nativeCalls } = makeWorld()
	const styles = callsTo(nativeCalls, SET_STYLE)
	assert.equal(styles.length, 1, `${styles.length} style calls at start`)
	assert.equal(styles[0].args.length, 1, 'setStyle takes one argument')
})

check('the start push is the only one marked as the first', () => {
	// The jar keeps the layout of the rows on screen for the first style and lets
	// them pick it up at their next bind, and repaints them for a change. It can
	// only tell them apart by this key, so every push carries it and exactly one
	// is true.
	const world = makeWorld()
	const first = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(first.length, 1, 'start did not send exactly one style')
	assert.equal(JSON.parse(first[0].args[0]).initial, true, 'the start push is not marked as the first')

	const panda = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Panda'),
	)
	assert.ok(panda, 'Panda is not on the screen')
	panda.props.onPress()
	runTimers(world, 20)

	const all = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(all.length, 2, 'the change did not reach the jar')
	assert.equal(JSON.parse(all[1].args[0]).initial, false, 'a change was marked as the first style')
	for (const call of all) {
		assert.equal(
			Object.hasOwn(JSON.parse(call.args[0]), 'initial'),
			true,
			'a push left the key out',
		)
	}
})

check('the style is the JSON the jar parses', () => {
	const { nativeCalls } = makeWorld()
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.deepEqual(Object.keys(style).sort(), [
		'alignMine',
		'alignOthers',
		'border',
		'chats',
		'color',
		'enabled',
		'fill',
		'flag',
		'imageUrl',
		'initial',
		'maxWidth',
		'mediaImages',
		'mediaStickers',
		'mineColor',
		'mineGradient',
		'othersGradient',
		'padding',
		'paddingY',
		'pattern',
		'patternColor',
		'radius',
		'roleColors',
		'strokeColor',
		'strokeWidth',
		'textGradient',
	])
	assert.equal(style.enabled, true)
	// One colour for every bubble: both keys carry the same value, so the jar never
	// has to work out which message is his.
	assert.equal(style.color, '#2B7FFF')
	assert.equal(style.mineColor, '#2B7FFF')
	assert.equal(style.radius, 16)
	assert.equal(style.strokeWidth, 0)
	assert.equal(style.strokeColor, '#00000000', 'no border means a transparent one')
	assert.equal(style.padding, 8, 'the jar needs room inside the bubble for the text')
})

check('nothing about the signed-in user goes out any more', () => {
	// One colour for every bubble, so there is no id to look for and no re-send when the
	// client finally knows who is signed in: that re-send was the five-second glitch.
	const world = makeWorld()
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal('meId' in style, false, 'an id is still in the payload')
	const copied = logAfterStart(world)
	for (const gone of ['meId', 'mine mode']) {
		assert.equal(copied.includes(gone), false, `the log still talks about ${gone}: ${copied}`)
	}
})

check('the saved colour, radius and border width are what is sent', () => {
	const { nativeCalls } = makeWorld({
		saved: {
			colour: '#00FF00',
			radius: 22,
			borderWidth: 2,
			borderColour: '#FFFFFF',
		},
	})
	const style = JSON.parse(callsTo(nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.color, '#00FF00')
	assert.equal(style.mineColor, '#00FF00')
	assert.equal(style.radius, 22)
	assert.equal(style.strokeWidth, 2)
	assert.equal(style.strokeColor, '#FFFFFF')
})

check('a bubble is always on, and a stored off draws instead of clearing', () => {
	// The switch is gone from the screen, so a storage that still says off is ignored:
	// the jar is sent the style, and never the clear.
	const { nativeCalls } = makeWorld({ saved: { bubbleOn: false } })
	const styles = callsTo(nativeCalls, SET_STYLE)
	assert.equal(styles.length, 1, 'a stored off did not send a style')
	assert.equal(JSON.parse(styles[0].args[0]).enabled, true, 'the jar was told the bubble is off')
	assert.equal(callsTo(nativeCalls, CLEAR).length, 0, 'a stored off cleared the bubble')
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

check('the country row sits above Copy log and says None until one is picked', () => {
	const world = makeWorld()
	const flat = hosts(screen(world))
	const at = label => flat.findIndex(node => typeof node.props?.onPress === 'function' && texts(node)[0] === label)
	const flagAt = at('Country flags')
	const copyAt = at('Copy log')
	assert.ok(flagAt >= 0, 'the Country flags row is not on the screen')
	assert.ok(copyAt > flagAt, 'the Country flags row is not above Copy log')
	const words = texts(screen(world))
	assert.ok(words.includes('None'), 'the row does not say None when nothing is picked')
	assert.ok(words.includes('Custom Text Color'), 'the text colour row is not on the screen')
	assert.equal(words.includes('Israel'), false, 'Israel is on the screen')
})

check('the picker opens at once, with only the top of the list built', () => {
	// The complaint this answers: tapping the row built 251 rows before the screen
	// appeared, so the tap looked dead and the picker turned up a moment later.
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	const tree = screen(world)
	const flags = flagImages(tree)
	assert.ok(flags.length > 0, 'the picker drew no flags at all')
	assert.ok(flags.length < 40, `the picker built ${flags.length} rows before it was on`)
	const words = texts(tree)
	assert.ok(words.includes('Country flags'), 'the picker has no title')
	assert.ok(words.includes('Afghanistan'), 'the top of the list is not there')
	assert.equal(words.includes('Zimbabwe'), false, 'the whole list was built on open')
	assert.ok(
		hosts(tree).find(node => node.props?.placeholder === 'Search country'),
		'the search field is not on the picker',
	)
})

check('the rest of the list arrives a chunk at a time', () => {
	// Nothing is built before the screen is on, but everything is built in the end even
	// if the client never reports a scroll.
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	screen(world)
	runTimers(world, 20)
	const words = texts(screen(world))
	assert.ok(words.includes('Zimbabwe'), 'the list never finished building')
	assert.ok(words.includes('Afghanistan'), 'the list lost its top on the way')
})

check('a scroll near the end builds the next rows and keeps the ones above', () => {
	// The list only grows. Rows that have been built keep their key and their country,
	// which is what makes the row under his finger the row that answers the tap.
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	const before = flagImages(screen(world)).length
	scrollFlags(world, 100000)
	const tree = screen(world)
	assert.ok(flagImages(tree).length > before, 'a scroll at the end built nothing')
	assert.ok(texts(tree).includes('Afghanistan'), 'the rows above were thrown away')
})

check('every row picks the country it shows, wherever it sits in the list', () => {
	// The row under his finger carries its own country, so a tap cannot land on another
	// one - not at the top, not at the end of the built rows, not after a scroll.
	const tryRow = (index, scroll) => {
		const world = makeWorld()
		pressRow(world, 'Country flags').props.onPress()
		if (scroll) scrollFlags(world, 100000)
		const rows = countryRows(screen(world))
		assert.ok(rows[index], `row ${index} is not built`)
		const name = texts(rows[index])[0]
		rows[index].props.onPress()
		const shown = texts(screen(world))
		assert.ok(shown.includes(name), `row ${index} (${name}) picked a different country`)
	}
	for (const index of [0, 1, 2, 20, 23]) tryRow(index, false)
	// The rows the second chunk built, after a scroll.
	for (const index of [24, 30, 40]) tryRow(index, true)
})

check('the settings open on the main page after they have been closed', () => {
	// The page is kept across the host's redraws, so a silence between two draws is what
	// says the settings were closed and opened again.
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	assert.ok(texts(screen(world)).includes('Afghanistan'), 'the picker did not open')

	const real = Date.now
	let now = real()
	Date.now = () => now
	try {
		// A redraw straight away is the host redrawing, not a new open.
		now += 100
		assert.ok(texts(screen(world)).includes('Afghanistan'), 'a redraw closed the picker')
		// He leaves the settings, and comes back later.
		now += 5000
		const after = texts(screen(world))
		assert.ok(after.includes('Copy log'), 'the settings came back on the country list')
		assert.equal(after.includes('Afghanistan'), false, 'the country list is still open')
	} finally {
		Date.now = real
	}
})

check('the picker closes on a pick, and the pick reaches the jar', () => {
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	// Egypt is far enough down the list that it is not built until the list is scrolled.
	assert.ok(scrollToName(world, 'Egypt'), 'Egypt never appeared in the list')
	const tree = screen(world)
	assert.ok(texts(tree).includes('Selected') === false, 'a country is pinned when none is picked')
	const egypt = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Egypt'),
	)
	assert.ok(egypt, 'Egypt is not in the list')
	egypt.props.onPress()
	runTimers(world, 20)

	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.flag, 'eg', 'the picked country did not reach the jar')
	assert.equal(world.storage.cache.flag, 'eg', 'the picked country was not saved')
	const after = texts(screen(world))
	assert.ok(after.includes('Egypt'), 'the row does not show the picked country')
	assert.equal(after.includes('Afghanistan'), false, 'the picker did not close')
})

check('the picked country is pinned at the top, and tapping it clears it', () => {
	const world = makeWorld({ saved: { flag: 'eg' } })
	pressRow(world, 'Country flags').props.onPress()
	const tree = screen(world)
	assert.ok(texts(tree).includes('Selected'), 'the picked country is not pinned')
	const rows = hosts(tree).filter(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Egypt'),
	)
	assert.equal(rows.length, 1, `Egypt appears ${rows.length} times: pinned and in the run`)

	rows[0].props.onPress()
	runTimers(world, 20)
	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.flag, '', 'tapping the picked country did not clear it')
	assert.equal(world.storage.cache.flag, '', 'the cleared country was not saved')
})

check('the arrow on the picker closes it and goes back to the settings', () => {
	// It was decoration: the page came from a cached tree that did not name the page in
	// its keys, so closing set the page and nothing was drawn.
	const world = makeWorld()
	pressRow(world, 'Country flags').props.onPress()
	assert.ok(texts(screen(world)).includes('Afghanistan'), 'the picker did not open')
	const back = pressRow(world, '\u2039  test')
	assert.ok(back, 'the picker has no back arrow')
	assert.equal(typeof back.props.onPress, 'function', 'the back arrow does nothing')
	back.props.onPress()
	const after = texts(screen(world))
	assert.ok(after.includes('Copy log'), 'the settings page did not come back')
	assert.equal(after.includes('Afghanistan'), false, 'the picker is still open')
})

check('the country row is the shape of Copy log, with the flag and its name on it', () => {
	const world = makeWorld({ saved: { flag: 'eg' } })
	const flat = hosts(screen(world))
	const row = flat.find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Country flags',
	)
	const copy = flat.find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Copy log',
	)
	const mine = styleOf(row)
	const theirs = styleOf(copy)
	for (const key of ['backgroundColor', 'borderRadius', 'paddingHorizontal', 'paddingVertical']) {
		assert.equal(mine[key], theirs[key], `the country row's ${key} is not Copy log's`)
	}
	// One row, not a label with a subtitle under it.
	assert.deepEqual(texts(row), ['Country flags', 'Egypt'], `the row shows ${JSON.stringify(texts(row))}`)
	assert.ok(
		hosts(row).some(node => node.type === 'Image' && String(node.props?.source?.uri ?? '').startsWith('data:image/png')),
		'the row does not draw the picked flag',
	)
})

check('the text colour row sits between the country row and Copy log and opens its page', () => {
	const world = makeWorld()
	const flat = hosts(screen(world))
	const at = label =>
		flat.findIndex(node => typeof node.props?.onPress === 'function' && texts(node)[0] === label)
	const flagAt = at('Country flags')
	const copyAt = at('Copy log')
	const rowAt = at('Custom Text Color')
	assert.ok(rowAt > flagAt, 'the text colour row is not below the country row')
	assert.ok(rowAt < copyAt, 'the text colour row is not above Copy log')
	const row = flat[rowAt]
	const shape = styleOf(row)
	assert.equal(shape.backgroundColor, '#16171A', 'the row is not a card like Copy log')
	assert.equal(shape.borderRadius, 12, 'the row is not rounded like Copy log')
	assert.deepEqual(texts(row), ['Custom Text Color', 'None'], `the row shows ${JSON.stringify(texts(row))}`)

	row.props.onPress()
	const page = screen(world)
	const words = texts(page)
	for (const word of ['Custom Text Color', 'From', 'To', 'Done', 'Not set']) {
		assert.ok(words.includes(word), `the page has no ${word}`)
	}
	assert.ok(
		hosts(page).some(
			node =>
				node.type === 'Image' &&
				String(node.props?.source?.uri ?? '').startsWith('data:image/png'),
		),
		'the page has no wheel',
	)
	const quick = quickSwatches(page)
	assert.equal(quick.length, 8, `the page has ${quick.length} quick colours, not 8`)
})

check('a quick colour fills the end, and Done saves the pair and sends it once', () => {
	const world = makeWorld()
	pressRow(world, 'Custom Text Color').props.onPress()
	const quick = quickSwatches(screen(world))
	// The other end is empty, so the pair is this colour at both ends: the screen never
	// holds half a gradient.
	const picked = styleOf(quick[0]).backgroundColor
	quick[0].props.onPress()
	assert.ok(
		texts(screen(world)).includes(String(picked).toUpperCase()),
		'the hex does not follow the quick colour',
	)

	const pushes = callsTo(world.nativeCalls, SET_STYLE).length
	const done = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Done',
	)
	assert.ok(done, 'the page has no Done')
	done.props.onPress()
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		pushes + 1,
		'Done sent a style per end instead of one',
	)
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).pop().args[0])
	const hex = String(picked).toLowerCase()
	assert.deepEqual(style.textGradient, { from: hex, to: hex })
	assert.equal(world.storage.cache.textFrom, hex, 'the from end was not saved')
	assert.equal(world.storage.cache.textTo, hex, 'the to end was not saved')
	const back = texts(screen(world))
	assert.ok(back.includes('Copy log'), 'Done did not close the page')
})

check('the row shows the pair as two swatches once one is set', () => {
	const world = makeWorld({ saved: { textFrom: '#7c5cff', textTo: '#ff5c8a' } })
	const row = pressRow(world, 'Custom Text Color')
	assert.deepEqual(texts(row), ['Custom Text Color'], 'the row still shows text instead of swatches')
	const dots = hosts(row).filter(node => styleOf(node).borderRadius === 9)
	assert.equal(dots.length, 2, `the row shows ${dots.length} swatches`)
	assert.deepEqual(dots.map(node => styleOf(node).backgroundColor), ['#7C5CFF', '#FF5C8A'])
})

check('Done with nothing set sends no gradient and leaves the text alone', () => {
	const world = makeWorld()
	pressRow(world, 'Custom Text Color').props.onPress()
	const pushes = callsTo(world.nativeCalls, SET_STYLE).length
	const done = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Done',
	)
	done.props.onPress()
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		pushes,
		'an empty pair sent a style',
	)
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).pop().args[0])
	assert.equal(style.textGradient, null, 'an empty pair sent a gradient')
	assert.equal(world.storage.cache.textFrom, '', 'an empty pair wrote storage')
	assert.ok(texts(screen(world)).includes('Copy log'), 'Done did not close the page')
})

check('the Gradient switch starts on with a pair saved and off with none', () => {
	const none = makeWorld()
	pressRow(none, 'Custom Text Color').props.onPress()
	assert.equal(gradientSwitch(screen(none)).props.value, false, 'the switch is on with nothing saved')
	const saved = makeWorld({ saved: { textFrom: '#7c5cff', textTo: '#ff5c8a', textOn: true } })
	pressRow(saved, 'Custom Text Color').props.onPress()
	assert.equal(gradientSwitch(screen(saved)).props.value, true, 'the switch is off with a pair saved')
})

check('switching the gradient off keeps the pair, sends null and dims the row', () => {
	const world = makeWorld({ saved: { textFrom: '#7c5cff', textTo: '#ff5c8a', textOn: true } })
	pressRow(world, 'Custom Text Color').props.onPress()
	gradientSwitch(screen(world)).props.onValueChange(false)
	const done = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Done',
	)
	done.props.onPress()

	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).pop().args[0])
	assert.equal(style.textGradient, null, 'a switched-off pair was sent')
	assert.equal(world.storage.cache.textFrom, '#7c5cff', 'the pair was forgotten')
	assert.equal(world.storage.cache.textTo, '#ff5c8a', 'the pair was forgotten')
	assert.equal(world.storage.cache.textOn, false, 'the switch was not saved')

	const row = pressRow(world, 'Custom Text Color')
	const wrap = hosts(row).find(node => styleOf(node).opacity === 0.35)
	assert.ok(wrap, 'the row does not show the pair dimmed while the switch is off')
	assert.equal(
		hosts(wrap).filter(node => styleOf(node).borderRadius === 9).length,
		2,
		'the dimmed row does not show both colours',
	)
})

check('turning the switch back on paints the same pair', () => {
	const world = makeWorld({ saved: { textFrom: '#7c5cff', textTo: '#ff5c8a', textOn: false } })
	pressRow(world, 'Custom Text Color').props.onPress()
	gradientSwitch(screen(world)).props.onValueChange(true)
	const done = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === 'Done',
	)
	done.props.onPress()
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).pop().args[0])
	assert.deepEqual(style.textGradient, { from: '#7c5cff', to: '#ff5c8a' })
	assert.equal(world.storage.cache.textOn, true)
})

check('the arrow leaves the text colour as it was', () => {
	const world = makeWorld({ saved: { textFrom: '#7c5cff', textTo: '#ff5c8a' } })
	pressRow(world, 'Custom Text Color').props.onPress()
	quickSwatches(screen(world))[2].props.onPress()
	const back = pressRow(world, '\u2039  test')
	assert.ok(back, 'the page has no back arrow')
	back.props.onPress()
	assert.equal(world.storage.cache.textFrom, '#7c5cff', 'the arrow saved a change')
	assert.equal(world.storage.cache.textTo, '#ff5c8a', 'the arrow saved a change')
	assert.ok(texts(screen(world)).includes('Copy log'), 'the arrow did not close the page')
})

check('the settings screen draws the four controls the jar has', () => {
	const { exported } = makeWorld()
	const tree = render(exported.SettingsComponent({}))
	const found = texts(tree)
	for (const label of [
		'test',
		'Bubble',
		'Bubble colour',
		'Bubble picture',
		'Styles',
		'Radius',
		'Border width',
		'Border colour',
		'Fill transparency',
		'Border transparency',
		'Padding',
		'Copy log',
	]) {
		assert.ok(
			found.some(text => text.includes(label)),
			`the rendered screen is missing "${label}"`,
		)
	}
	// The role row stays out: the role colour belongs to his own Role Text Color plugin.
	for (const gone of ['Role text colour', 'My messages', "Other people's"]) {
		assert.equal(found.some(text => text.includes(gone)), false, `"${gone}" is still on the screen`)
	}
	const elements = hosts(tree)
	assert.ok(elements.length > 15, `only ${elements.length} elements were drawn`)
	assert.ok(elements.some(node => node.type === 'ScrollView'), 'no scroll view')
})

check('the two sides and the chats scope are on the screen and reach the jar', () => {
	// His own bubbles and everyone else's pick a side separately, so every combination is
	// available, including both on the same side. Chats decides which chats get a bubble.
	const world = makeWorld()
	const first = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(first.alignMine, 'right', 'his own bubbles do not start on the right')
	assert.equal(first.alignOthers, 'left', "everyone else's bubbles do not start on the left")
	assert.equal(first.chats, 'both', 'the default scope is not both')

	const words = texts(screen(world))
	for (const label of ['Mine', 'Others', 'Chats', 'Right', 'Left', 'DMs only', 'Servers only', 'Both']) {
		assert.ok(words.includes(label), `"${label}" is not on the screen`)
	}

	// Three controls, by the choices each offers: two two-way, one three-way.
	const controls = hosts(world.exported.SettingsComponent({})).filter(node =>
		Array.isArray(node.props?.options),
	)
	const twoWay = controls.filter(node => node.props.options.length === 2)
	const threeWay = controls.find(node => node.props.options.length === 3)
	assert.equal(twoWay.length, 2, `${twoWay.length} two-way controls, not two`)
	assert.ok(threeWay, 'the chats row has no three-way control')

	const labels = control => Array.from(control.props.options).map(one => String(one.label))
	// The cells sit the way the words do: Left on the left, Right on the right.
	for (const control of twoWay) assert.deepEqual(labels(control), ['Left', 'Right'])
	assert.deepEqual(labels(threeWay), ['DMs only', 'Servers only', 'Both'])

	const pick = (control, key) => {
		control.props.onChange(key)
		runTimers(world, 20)
		return JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	}

	// Mine on the left, then Others on the left as well: both on one side is a
	// combination he asked for, and neither selector may drag the other with it.
	const [mine, others] = twoWay
	assert.equal(pick(mine, 'left').alignMine, 'left')
	assert.equal(world.storage.cache.alignOthers, 'left', 'moving his own side moved the others')
	assert.equal(pick(others, 'right').alignOthers, 'right')
	assert.equal(pick(mine, 'right').alignMine, 'right')
	assert.equal(pick(others, 'left').alignOthers, 'left')

	assert.equal(pick(threeWay, 'dms').chats, 'dms')
	assert.equal(pick(threeWay, 'servers').chats, 'servers')
	assert.equal(pick(threeWay, 'both').chats, 'both')
	assert.equal(world.storage.cache.chats, 'both')
})

check('changing a setting sends the new style to the jar', () => {
	const world = makeWorld()
	const tree = world.exported.SettingsComponent({})
	const border = hosts(tree).find(node => node.props?.label === 'Border width')
	assert.ok(border, 'the border width slider is not on the screen')

	// A drag is quiet: the preview follows in JS, and the jar hears the value once,
	// when the finger comes up.
	border.props.onChange(3)
	runTimers(world, 20)
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		1,
		'a step of the drag reached the jar',
	)
	border.props.onRelease()

	const last = world.nativeCalls[world.nativeCalls.length - 1]
	assert.equal(last.name, SET_STYLE, 'a change did not reach the jar')
	const style = JSON.parse(last.args[0])
	assert.equal(style.strokeWidth, 3)
	assert.equal(style.strokeColor, '#FFFFFF')
})

check('every row on the screen reaches the jar', async () => {
	// He has said he hates a control that does nothing, so each slider is driven and
	// its value has to arrive in the style JSON the jar parses.
	const world = makeWorld()
	const nativeCalls = world.nativeCalls
	const tree = world.exported.SettingsComponent({})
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
		assert.equal(nativeCalls.length, before, `${label} pushed in the middle of a drag`)
		row.props.onRelease()
		assert.equal(nativeCalls.length, before + 1, `${label} did not reach the jar`)
		const style = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
		assert.equal(style[key], value, `${label} sent ${style[key]}`)
	}

	// One colour row, and the border's own colour.
	for (const label of ['Bubble colour', 'Border colour']) {
		assert.ok(rowFor(label), `${label} is not on the screen`)
	}
	for (const gone of ['My messages', "Other people's", 'Avatar inside bubble']) {
		assert.equal(rowFor(gone), undefined, `"${gone}" is still on the screen`)
	}

	// A colour picked on the wheel lands on the one colour every bubble takes.
	const wheel = hosts(tree).find(node => typeof node.props?.onPick === 'function')
	assert.ok(wheel, 'there is no colour wheel')
	wheel.props.onPick('#123456')
	runTimers(world, 20)
	const style = JSON.parse(nativeCalls[nativeCalls.length - 1].args[0])
	assert.equal(style.color, '#123456')
	assert.equal(style.mineColor, '#123456', 'the two colour keys came apart')
})

check('thirty redraws write nothing and send nothing, even on a client that echoes', () => {
	// His log: "settings: drew 31 times in 45546ms of one open, 30 from us". The screen had
	// switches, and every redraw made each switch report its state back, which was a write,
	// a style re-sent to the jar and another redraw. This reproduces that client: every
	// switch and slider on the screen reports its value on every redraw, so a screen that
	// writes on a draw produces thirty writes here. It did, before the switches became
	// press rows; now it produces none.
	const world = makeWorld({ echoControls: true })
	const sends = callsTo(world.nativeCalls, SET_STYLE).length
	const drawsBefore = world.stateCalls.length

	for (let draw = 0; draw < 30; draw++) render(world.exported.SettingsComponent({}))

	assert.equal(
		world.stateCalls.length,
		drawsBefore,
		`${world.stateCalls.length - drawsBefore} writes came from redrawing the screen`,
	)
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		sends,
		'a style was re-sent while nothing was touched',
	)
	// Nothing on this screen is a host control that reports its own state back, which
	// is the path that looped: no switch, no host slider. If one comes back, the
	// echoing client above starts counting and the write count goes up with it.
	assert.equal(
		world.echoes.n,
		0,
		'a control on the screen reports its own state back on every redraw',
	)
	// And the reason: there is no switch left on this screen to echo at all.
	const tree = render(world.exported.SettingsComponent({}))
	assert.equal(
		hosts(tree).filter(node => node.type === 'Switch').length,
		0,
		'a switch is back on the settings screen',
	)
})

check('the screen has two sections and the picture field the jar now draws', async () => {
	const world = makeWorld()
	const flat = hosts(screen(world))
	const words = flat.filter(node => node.type === 'Text').flatMap(node => texts(node))

	for (const heading of ['Colour', 'Styles']) {
		assert.ok(words.includes(heading), `there is no "${heading}" section (in ${JSON.stringify(words).slice(0, 900)})`)
	}
	// The four families are one Styles section now: their own headings are gone.
	for (const gone of ['Animals and shapes', 'Countries', 'Seasonal', 'Text']) {
		assert.equal(words.includes(gone), false, `the "${gone}" heading is still on the screen`)
	}

	// 0.17.0 reads imageUrl and paints it, so the field is on the screen and the
	// link reaches the jar in the style. Typing no longer applies it: a half-typed
	// link went to the jar and into storage on every keystroke, so the field sets a
	// draft and a Set button applies it.
	const field = flat.find(node => node.props?.placeholder === 'Paste an image link')
	assert.ok(field, 'there is no field for a bubble picture')
	assert.equal(field.props.defaultValue, '', 'the picture starts from an empty link')
	assert.equal(
		JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0]).imageUrl,
		'',
		'the style does not carry an empty picture',
	)
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	field.props.onChangeText('https://example.test/bubble')
	runTimers(world, 20)
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		before,
		'a half-typed link was sent to the jar',
	)
	assert.equal(world.storage.cache.imageUrl ?? '', '', 'a half-typed link was saved')

	const set = flat.find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Set'),
	)
	assert.ok(set, 'there is no Set button for the picture')
	set.props.onPress()
	await settle()
	runTimers(world, 20)
	const typed = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(typed.imageUrl, 'https://example.test/bubble', 'the link did not reach the jar')
	assert.equal(world.storage.cache.imageUrl, 'https://example.test/bubble', 'the link was not saved')

	// The preview draws the same picture clipped inside the pill, with the colour
	// underneath, so a link that will not load still leaves a bubble.
	const withPicture = makeWorld({ saved: { imageUrl: 'https://example.test/bubble.png' } })
	// Two in the preview pill (one per message) and one in the small field thumbnail,
	// which is a plain style object rather than the pill's absolute fill.
	const drawn = hosts(render(withPicture.exported.SettingsComponent({}))).filter(
		node =>
			node.type === 'Image' &&
			node.props?.source?.uri === 'https://example.test/bubble.png' &&
			Array.isArray(node.props?.style),
	)
	assert.equal(drawn.length, 2, 'the preview does not draw the picture in both bubbles')
	// A picture is the fill, not a layer over the colour: with the picture showing there
	// is no colour painted under it, so the transparency fades the picture onto the card
	// instead of onto a blue pill. That was the defect he called the biggest problem.
	const underPicture = hosts(render(withPicture.exported.SettingsComponent({}))).filter(node => {
		const background = node.props?.style?.backgroundColor
		return typeof background === 'string' && background.startsWith('rgba(43,127,255')
	})
	assert.equal(underPicture.length, 0, 'the colour is still painted under the picture')

	// Without a picture the colour is the fill, exactly as before.
	const plain = hosts(render(makeWorld().exported.SettingsComponent({}))).filter(node => {
		const background = node.props?.style?.backgroundColor
		return typeof background === 'string' && background.startsWith('rgba(43,127,255')
	})
	assert.equal(plain.length, 2, 'the colour stopped being the fill when there is no picture')

	for (const picture of drawn) {
		assert.equal(typeof picture.props.onError, 'function', 'a picture that fails has no fallback')
		picture.props.onError()
	}
	assert.ok(withPicture.stateCalls.length > 0, 'a picture that fails does not drop itself')
})

check('every message row is noted for the jar, and handed back as it came', () => {
	// The hook is his Role Text Color plugin's mechanism: patch RowManager.generate,
	// which every chat row comes from, so a bubble cannot miss a row the way a view
	// walk could. This half only notes the id; the jar draws, and the row is not
	// touched at all: the jar's own probe says his Message class has no field a marker
	// could live in, so a copy carrying one was work for nothing.
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	const built = { type: 1, message: { id: 'm-1', textColor: 0xdbdee1 } }
	const row = manager.generate({ row: built })

	assert.equal(row, built, 'the row was replaced instead of handed back')
	assert.equal(row.message.textColor, 0xdbdee1, 'the plugin wrote a message text colour')
	assert.deepEqual(Object.keys(built.message).sort(), ['id', 'textColor'], 'the client row was written to')

	// The id goes out with the row, before the client binds it: his 1.2.55 log shows
	// every first bind missing while the notes waited for a batch.
	const notes = callsTo(world.nativeCalls, NOTE_ROWS)
	assert.equal(notes.length, 1, `${notes.length} calls for one row`)
	assert.deepEqual(JSON.parse(notes[0].args[0]), ['m-1'], 'the id did not reach the jar')
})

check('a fling cannot flood the bridge, and every id still arrives once', () => {
	// The id has to reach the jar before the row binds, so it goes out with the row.
	// The per-frame budget is what stops a five-hundred-row fling from turning that
	// into five hundred calls in one frame: forty go out now, the rest are batched.
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	for (let index = 0; index < 500; index++) {
		manager.generate({ row: { type: 1, message: { id: `m-${index}` } } })
	}
	const straight = callsTo(world.nativeCalls, NOTE_ROWS).length
	// One frame's budget, plus a second budget if the loop straddled a window edge.
	assert.ok(
		straight >= 40 && straight <= 45,
		`${straight} calls went out in one frame, not one budget of 40`,
	)

	runTimers(world)
	const notes = callsTo(world.nativeCalls, NOTE_ROWS)
	const ids = notes.flatMap(call => JSON.parse(call.args[0]))
	assert.equal(ids.length, 500, `${ids.length} ids for 500 rows`)
	assert.equal(new Set(ids).size, 500, 'an id was sent twice')
	assert.ok(notes.length <= 43, `${notes.length} calls for 500 rows`)
})

check('a message the client fills in after the row is built still has its text', () => {
	// The row is built before the client has put the message's text on it. A copy that
	// froze the message at that moment would hand the jar a row with no text, which is
	// what every first bind in his 1.2.55 log reports.
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	const built = { type: 1, message: { id: 'm-late' } }
	const row = manager.generate({ row: built })
	assert.equal(row.message.content, undefined, 'the stub filled the text in too early')

	built.message.content = [{ type: 'text', content: 'hello' }]
	assert.equal(row.message.content?.[0]?.content, 'hello', 'the row froze the message without its text')
	assert.deepEqual(Object.keys(built.message).sort(), ['content', 'id'], 'the client message was written to')
})

check('a row that is not a message, or has no id, is left exactly as it came', () => {
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	const other = { type: 2, message: { id: 'x' } }
	assert.equal(manager.generate({ row: other }), other, 'a non-message row was copied')
	const noId = { type: 1, message: {} }
	assert.equal(manager.generate({ row: noId }), noId, 'a message with no id was copied')
	const noMessage = { type: 1 }
	assert.equal(manager.generate({ row: noMessage }), noMessage, 'a row with no message was copied')
	runTimers(world)
	assert.equal(callsTo(world.nativeCalls, NOTE_ROWS).length, 0, 'an id was noted for a row with none')
})

check('the same message twice is one id, and a new one is its own call', () => {
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	manager.generate({ row: { type: 1, message: { id: 'm-same' } } })
	manager.generate({ row: { type: 1, message: { id: 'm-same' } } })
	manager.generate({ row: { type: 1, message: { id: 'm-other' } } })
	runTimers(world)
	const ids = callsTo(world.nativeCalls, NOTE_ROWS).flatMap(call => JSON.parse(call.args[0]))
	assert.deepEqual(ids.slice().sort(), ['m-other', 'm-same'], 'an id was sent twice')
})

check('stopping the plugin takes the hook out and drops what was waiting', () => {
	const world = makeWorld()
	const manager = new (world.finderModules[0].default)()
	// Fill the frame's budget so the next id is queued rather than sent.
	for (let index = 0; index < 40; index++) {
		manager.generate({ row: { type: 1, message: { id: `m-${index}` } } })
	}
	manager.generate({ row: { type: 1, message: { id: 'm-stop' } } })
	const before = callsTo(world.nativeCalls, NOTE_ROWS).length
	for (const fn of world.cleanups) fn()
	runTimers(world)
	assert.equal(
		callsTo(world.nativeCalls, NOTE_ROWS).length,
		before,
		'a stopped plugin still sent a queued id',
	)

	const plain = { type: 1, message: { id: 'm-after' } }
	const after = manager.generate({ row: plain })
	assert.equal(after, plain, 'the hook is still in place after a stop')
	assert.equal(callsTo(world.nativeCalls, NOTE_ROWS).length, before, 'a stopped plugin noted a row')
})

check('a client with no RowManager still starts, and says so once', () => {
	const world = makeWorld({ noFinders: true })
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'the style was not sent')
	assert.ok(
		logAfterStart(world).includes('the module finder is missing'),
		'the log does not say the finder was missing',
	)
})

check('the colour styles sit under the colour row, the drawn ones under Styles', () => {
	const world = makeWorld()
	const tree = render(world.exported.SettingsComponent({}))
	const flat = hosts(tree)
	const where = label =>
		flat.findIndex(node => texts(node).includes(label) && node.type === 'Text')
	const colourRow = where('Bubble colour')
	const stylesHeading = where('Styles')
	assert.ok(colourRow > 0, 'the colour row is not on the screen')
	assert.ok(stylesHeading > colourRow, 'the Styles section is not below the colour section')
	for (const name of ['Default', 'Graphite', 'Cyberpunk', 'Aurora', 'Indigo']) {
		const at = where(name)
		assert.ok(at > colourRow && at < stylesHeading, `"${name}" is not in the colour strip`)
	}
	for (const drawn of ['Panda', 'Fox', 'Snow day', 'Moonlight', 'Party', 'Ramadan']) {
		const at = where(drawn)
		assert.ok(at > stylesHeading, `"${drawn}" is not in the Styles section`)
	}

	// Forty-four styles, each reachable once: thirteen in the colour strip, thirty-one
	// in the Styles grid. A country is not a style any more: it is a flag he picks.
	const names = flat
		.filter(node => node.type === 'Pressable')
		.flatMap(node => texts(node))
		.filter(text => text.length > 1)
	const counts = new Map()
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
	const presetNames = [...counts.keys()].filter(name => counts.get(name) === 1)
	assert.ok(
		presetNames.length >= 44,
		`only ${presetNames.length} styles are on the screen once each, not forty-four`,
	)
	for (const gone of ['Egypt', 'Saudi Arabia', 'Japan', 'Brazil', 'Turkiye']) {
		assert.equal(counts.has(gone), false, `"${gone}" is still a chip on the screen`)
	}
})

check('picking a style sets the one colour and sends its stops', () => {
	const world = makeWorld()
	const tree = world.exported.SettingsComponent({})
	const aurora = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Aurora'),
	)
	assert.ok(aurora, 'Aurora is not on the screen')
	aurora.props.onPress()
	runTimers(world, 20)

	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.mineColor, '#60A5FA', 'the colour did not take the style')
	assert.equal(style.color, '#60A5FA', 'the two colour keys came apart')
	assert.deepEqual(style.mineGradient, ['#60A5FA', '#A78BFA'], 'the stops did not reach the jar')
	assert.equal(world.storage.cache.preset, 'aurora', 'the style was not saved')

	// A solid style sets one colour and no stops.
	const mango = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Mango'),
	)
	assert.ok(mango, 'Mango is not on the screen')
	mango.props.onPress()
	runTimers(world, 20)
	const solid = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(solid.mineColor, '#F59E0B')
	assert.deepEqual(solid.mineGradient, [])
})

check('the gradient keys the jar reads are arrays of hex, and empty for a solid style', () => {
	// 0.12.0 reads mineGradient, othersGradient and fillAngle under these exact names. A
	// solid style must send empty arrays rather than no key, or the jar can read a stale
	// gradient left over from the style before.
	for (const [preset, expected] of [
		['aurora', ['#60A5FA', '#A78BFA']],
		['tide', ['#14B8A6', '#3B82F6']],
		['cyberpunk', ['#7C3AED', '#BE185D']],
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
	runTimers(world)

	assert.equal(world.storage.cache.preset, '', 'the style stayed selected after a colour was picked')
	const style = JSON.parse(world.nativeCalls[world.nativeCalls.length - 1].args[0])
	assert.equal(style.color, '#123456')
	assert.deepEqual(style.mineGradient, [], 'the gradient stayed after the style came off')
})

check('a gradient pill fades once, not band by band', () => {
	// The bands overlap so no card background can show between them, and overlapping
	// translucent bands composite: twenty-four at 17% come out at 99%, which is why his
	// gradient pill looked solid at a transparency of 83. The bands are opaque now and
	// one layer carries the transparency.
	const world = makeWorld({ saved: { preset: 'cyberpunk', fill: 83 } })
	const nodes = previewNodes(world)
	const bands = bandsIn(nodes)
	assert.ok(bands.length >= 12, `the gradient drew ${bands.length} bands`)
	for (const band of bands) {
		assert.match(
			String(band.props.style.backgroundColor),
			/^#[0-9a-f]{6}$/i,
			`a band carries its own alpha: ${band.props.style.backgroundColor}`,
		)
	}

	const faded = nodes.filter(node => {
		const style = styleOf(node)
		return typeof style.opacity === 'number' && style.position === 'absolute'
	})
	assert.ok(faded.length >= 2, 'the fill layers are not faded as one layer')
	for (const layer of faded) {
		assert.ok(
			Math.abs(styleOf(layer).opacity - 0.17) < 0.001,
			`the layer opacity is ${styleOf(layer).opacity}, not 0.17`,
		)
	}
})

check('a style and a picture cannot both be the fill', () => {
	// The style's pattern and stops are painted over the fill, and the picture is the
	// fill, so the two cannot both be what the bubble looks like: whichever he picks
	// last wins, and the picture line says what happened.
	const world = makeWorld({ saved: { imageUrl: 'https://example.test/cat.jpg', preset: 'default' } })
	const tree = world.exported.SettingsComponent({})
	const chip = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Panda'),
	)
	assert.ok(chip, 'the Panda style is not on the screen')
	chip.props.onPress()
	assert.equal(world.storage.cache.imageUrl, '', 'the picture survived a style')
	assert.equal(world.storage.cache.preset, 'panda', 'the style was not applied')

	// And a picture still showing is not covered by a style that is already in storage:
	// the preview draws the picture and no pattern over it.
	const both = makeWorld({ saved: { imageUrl: 'https://example.test/cat.jpg', preset: 'panda' } })
	const nodes = previewNodes(both)
	const drawn = nodes.filter(
		node => node.type === 'Image' && node.props?.source?.uri === 'https://example.test/cat.jpg',
	)
	assert.ok(drawn.length > 0, 'the picture is not drawn')
	const pattern = nodes.filter(node => {
		const style = styleOf(node)
		return style.position === 'absolute' && style.overflow === 'hidden'
	})
	assert.equal(pattern.length, 0, 'a pattern is drawn over the picture')
})

check('a second colour is the one row: plus adds it, the bar and the pill blend it', () => {
	// Two colours are the stops the jar already paints, and the row shows them as From
	// and To with the blend between them. The + is what turns a flat bubble into one,
	// so nothing changes for anyone who never presses it.
	const world = makeWorld({ saved: { colour: '#F97316' } })
	const tree = world.exported.SettingsComponent({})
	const plus = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('+'),
	)
	assert.ok(plus, 'there is no + to add a second colour')
	assert.equal(world.storage.cache.colourB ?? '', '', 'a second colour was already set')

	plus.props.onPress()
	assert.equal(world.storage.cache.colourB, '#F97316', 'the second colour did not start from the first')

	// Two ends that differ draw the row and the blend bar between them. The + starts the
	// second end on the first colour, so the row shows two ends and no bar until he
	// picks something different: a bar between two equal colours would be a lie.
	const two = world.exported.SettingsComponent({})
	const ends = hosts(two).filter(node => {
		const style = styleOf(node)
		return style.width === 26 && style.height === 26 && typeof node.props?.onPress === 'function'
	})
	assert.equal(ends.length, 2, `the row drew ${ends.length} ends`)
	const differ = makeWorld({ saved: { colour: '#F97316', colourB: '#DB2777' } })
	const bar = hosts(differ.exported.SettingsComponent({})).find(node => {
		const style = styleOf(node)
		return style.width === 34 && style.height === 10
	})
	assert.ok(bar, 'the row does not draw the blend bar')

	// And the pill in the preview is the blend, drawn from his two colours.
	const blended = previewNodes(makeWorld({ saved: { colour: '#F97316', colourB: '#DB2777' } }))
	const stops = bandsIn(blended)
	assert.ok(stops.length >= 12, `the preview drew ${stops.length} blend bands`)
	const colours = new Set(stops.map(node => node.props.style.backgroundColor))
	assert.ok(colours.size > 6, 'the blend bands are all one colour')

	// One colour draws no bands at all.
	const flat = previewNodes(makeWorld({ saved: { colour: '#F97316', colourB: '' } }))
	assert.equal(bandsIn(flat).length, 0, 'a flat colour drew a gradient')
})

check('the wheel has From and To, and a style takes the second colour with it', () => {
	const world = makeWorld({ saved: { colour: '#F97316', colourB: '#DB2777' } })
	const tree = world.exported.SettingsComponent({})
	const wheel = hosts(tree).find(node => typeof node.props?.onPick === 'function')
	assert.ok(wheel, 'the colour sheet is not on the screen')
	assert.equal(wheel.props.which, 'colour', 'the sheet does not say which end it edits')
	assert.equal(typeof wheel.props.onEnd, 'function', 'the sheet has no From/To switch')

	// Switching the end is a state change: the sheet is redrawn on that end.
	const before = world.stateCalls.length
	wheel.props.onEnd('colourB')
	assert.ok(world.stateCalls.length > before, 'switching to To changed nothing')

	// A style brings its own colours, so the second colour goes with the style he had.
	const chip = hosts(world.exported.SettingsComponent({})).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Panda'),
	)
	assert.ok(chip, 'the Panda style is not on the screen')
	chip.props.onPress()
	assert.equal(world.storage.cache.colourB, '', 'the second colour survived a style')
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.mineGradient.length, 2, 'the style did not bring its own stops back')
})

check('the preview draws a gradient style as a gradient', () => {
	const aurora = previewNodes(makeWorld({ saved: { preset: 'aurora' } }))
	const stops = bandsIn(aurora)
	assert.ok(stops.length >= 12, `the preview drew ${stops.length} gradient bands`)
	const colours = new Set(stops.map(node => node.props.style.backgroundColor))
	assert.ok(colours.size > 6, 'the gradient bands are all one colour')

	const solid = bandsIn(previewNodes(makeWorld({ saved: { preset: 'mango' } })))
	assert.equal(solid.length, 0, 'a solid style drew a gradient in the preview')
})

check('the gradient bands tile, so no card background can show between them', () => {
	// Laid out as flex children, each band's width is rounded on its own and a 1px line
	// of the card showed through at every boundary. Each band is now pinned to its own
	// left edge and runs to the right edge, so the next one covers its tail: the only
	// edge left is a band over another band.
	const bands = bandsIn(previewNodes(makeWorld({ saved: { preset: 'aurora' } })))
	assert.ok(bands.length >= 12, `only ${bands.length} bands`)

	// The preview draws two pills, so the bands come in runs, one per pill, each run
	// starting at the left edge again.
	const runs = []
	for (const band of bands) {
		const style = band.props.style
		assert.equal(style.position, 'absolute', 'a band is not positioned')
		assert.equal(style.right, 0, 'a band does not run to the right edge')
		assert.equal(style.top, 0, 'a band does not start at the top')
		assert.equal(style.bottom, 0, 'a band does not reach the bottom')
		const left = Number.parseFloat(style.left)
		assert.ok(Number.isFinite(left), 'a band has no left edge')
		if (left === 0) runs.push([])
		runs.at(-1).push(left)
	}

	assert.ok(runs.length >= 1, 'no run of bands starts at the left edge')
	for (const run of runs) {
		assert.ok(run.length >= 12, `a pill has only ${run.length} bands`)
		const step = run[1] - run[0]
		assert.ok(step > 0, 'the bands do not advance')
		for (const [index, left] of run.entries()) {
			assert.ok(
				Math.abs(left - index * step) < 1e-9,
				`band ${index} starts at ${left}, not at ${index * step}`,
			)
		}
		assert.ok(
			Math.abs(run.at(-1) + step - 100) < 1e-6,
			'the last band does not reach the right edge',
		)
	}
})

check('the log says the colour and the shape that went out', () => {
	// One short line, so a log from his phone says what the phone was told: the colour,
	// whether the style is a gradient, the radius and both paddings.
	const world = makeWorld({ saved: { preset: 'aurora', radius: 20, padding: 12 } })
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('bubble: colour #60A5FA gradient #60A5FA to #A78BFA, radius 20, padding 12 x 7'),
		`the log does not say what went out: ${copied}`,
	)

	const plain = makeWorld({ saved: { colour: '#FF3382' } })
	assert.ok(
		logAfterStart(plain).includes('bubble: colour #FF3382, radius 16, padding 8 x 5'),
		'a solid style is not named in the log',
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

check('the preview shows the one colour, the padding, and the avatar outside', () => {
	// He said the preview does not reflect some settings. It shows the one colour every
	// bubble takes, the padding slider, and the avatar where the jar really draws it.
	const world = makeWorld({
		saved: { colour: '#FF0000', fill: 0, padding: 14, bubbleOn: true },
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
	for (const style of bubbles) {
		assert.equal(style.backgroundColor, 'rgba(255,0,0,1)', 'a bubble did not take the one colour')
		assert.equal(style.paddingHorizontal, 14, 'the preview padding does not follow the setting')
	}

	// The avatar always stays outside the pill, because the jar draws it outside.
	const rows = hosts(tree).filter(
		node => node.props?.style?.flexDirection === 'row' && node.props?.style?.gap === 8,
	)
	assert.equal(rows.length, 2, 'the preview does not draw two message rows')
	for (const row of rows) {
		assert.equal(row.props.children.length, 2, 'the preview moved the avatar inside the pill')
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

check('every drawn style reaches the jar as the id it draws under', () => {
	// The jar paints by style id, so the sixteen have to arrive as their own ids and the
	// thirteen with an empty pattern. A shape kind instead of an id draws nothing.
	const world = makeWorld()
	for (const preset of ['panda', 'snow-day', 'party', 'moonlight']) {
		const one = makeWorld({ saved: { preset } })
		const style = JSON.parse(callsTo(one.nativeCalls, SET_STYLE)[0].args[0])
		assert.equal(style.pattern, preset, `${preset} reached the jar as "${style.pattern}"`)
		assert.match(style.patternColor, /^#[0-9A-F]{6}$/)
	}
	for (const preset of ['default', 'aurora', 'mango']) {
		const one = makeWorld({ saved: { preset } })
		const style = JSON.parse(callsTo(one.nativeCalls, SET_STYLE)[0].args[0])
		assert.equal(style.pattern, '', `${preset} sent a pattern`)
	}
	assert.ok(world)
})

check('the preview draws a drawn style as shapes over its colour', () => {
	const shapesOf = preset =>
		previewNodes(makeWorld({ saved: { preset } })).filter(
			node =>
				node.props?.style?.position === 'absolute' &&
				Array.isArray(node.props?.style?.transform),
		)
	const panda = shapesOf('panda')
	assert.ok(panda.length >= 3, `the preview drew ${panda.length} shapes for Panda`)
	const colours = new Set(panda.map(node => node.props.style.backgroundColor))
	assert.equal(colours.size, 1, 'the shapes are not all one colour')
	// The accent at the jar's own alpha of 110/255, which is what a message shows: the
	// preview used to paint it at his fill transparency, which no bubble ever used.
	assert.equal([...colours][0], 'rgba(154,160,168,0.43)', 'the shapes are not the accent colour')

	assert.equal(shapesOf('mango').length, 0, 'a plain style drew shapes')
})

check('two sections hold all forty-four styles: Colour, then Styles', () => {
	const world = makeWorld()
	const tree = render(world.exported.SettingsComponent({}))
	const chips = hosts(tree).filter(
		node => typeof node.props?.onPress === 'function' && node.props?.style?.width === 60,
	)
	assert.equal(chips.length, 44, `the screen has ${chips.length} style chips`)
	const lines = texts(tree)
	assert.ok(lines.includes('Colour'), 'the Colour heading is missing')
	assert.ok(lines.includes('Styles'), 'the Styles heading is missing')
	// He asked for one Styles section, so the family headings are gone from the screen,
	// and the country styles with them: no chip and no word of them anywhere.
	for (const family of ['Animals and shapes', 'Countries', 'Seasonal']) {
		assert.equal(lines.includes(family), false, `the "${family}" heading is still there`)
	}
	for (const gone of ['Egypt', 'Saudi Arabia', 'Japan', 'Brazil', 'Turkiye']) {
		assert.equal(lines.includes(gone), false, `the "${gone}" style is still on the screen`)
	}
})

check('a storage that names a removed style loads on the default, with nothing missing', () => {
	// His install may still have one of the sixteen country styles picked. The screen
	// has to draw, the pill has to come up in the default colour, and nothing of the
	// old style may survive: no bands along its foot, no shape, no gradient.
	const world = makeWorld({ saved: { preset: 'saudi', colour: '#CE1126', fill: 0 } })
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.color, '#2B7FFF', 'the removed style did not fall back to the default')
	assert.equal(style.mineColor, '#2B7FFF', 'the two colours came apart')
	assert.deepEqual(style.mineGradient, [], 'the removed style kept gradient stops')
	assert.equal(style.pattern, '', 'the removed style still sends a shape')

	const tree = render(world.exported.SettingsComponent({}))
	assert.ok(tree, 'the screen drew nothing for a removed style')
	const bands = hosts(tree).filter(
		node =>
			node.props?.style?.position === 'absolute' &&
			node.props?.style?.height === 7 &&
			node.props?.style?.bottom === 0,
	)
	assert.equal(bands.length, 0, 'the removed style still draws its bands')

	// And the preview paints the default, so the pill he sees is the pill the jar gets.
	const pills = hosts(tree).filter(
		node => node.props?.style?.backgroundColor === 'rgba(43,127,255,1)',
	)
	assert.ok(pills.length > 0, 'the preview did not paint the default colour')
})

check('the text colour is gone from the screen, the payload and the preview', () => {
	// He moved the message text colour to his own Custom Text Color plugin, so this
	// one draws no text colour and offers no row for it.
	const world = makeWorld()
	const words = hosts(screen(world)).flatMap(node => texts(node))
	assert.equal(words.includes('Custom text colour'), false, 'the row is still on the screen')
	assert.equal(words.includes('Text colour'), false, 'the text colour row is still on the screen')

	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal('textColor' in style, false, 'a text colour still goes to the jar')
	assert.equal('textCustomColor' in style, false, 'the switch still goes to the jar')

	// A storage saved by a version that had them loads, and is ignored.
	const old = makeWorld({ saved: { textCustomColor: true, textColor: '#FF0000' } })
	const oldStyle = JSON.parse(callsTo(old.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal('textColor' in oldStyle, false, 'an old storage put a text colour back in the payload')
	assert.equal('textCustomColor' in oldStyle, false, 'an old storage put the switch back in the payload')

	const preview = hosts(screen(old)).find(
		node =>
			node.type === 'Text' &&
			JSON.stringify(node.props?.children) === JSON.stringify(['Are we still on for tonight?']),
	)
	assert.ok(preview, 'the preview text is not on the screen with an old storage')
	const previewStyle = Array.isArray(preview.props.style)
		? preview.props.style
		: [preview.props.style]
	assert.equal(
		previewStyle.some(one => one && one.color === '#FF0000'),
		false,
		'the preview still takes a text colour from an old storage',
	)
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

check('the Bubble row is gone from the screen', () => {
	// His instruction for this build: remove the toggle called Bubble, and force it on.
	// The row must be gone rather than disabled, and the line that said there is no
	// bubble goes with it, because it can no longer be true.
	const world = makeWorld()
	const words = hosts(screen(world)).flatMap(node => texts(node))
	assert.equal(words.includes('Bubble'), false, 'the Bubble row is still on the screen')
	assert.equal(
		words.includes('No bubble. Every message looks exactly as Discord draws it.'),
		false,
		'the no-bubble line is still on the screen',
	)
	for (const label of ['Bubble colour', 'Bubble picture', 'Fill transparency', 'Copy log']) {
		assert.ok(words.includes(label), `${label} left the screen with the toggle`)
	}

	// And nothing on the screen can clear it: every press, and the jar is never told.
	for (const host of hosts(screen(world))) {
		if (typeof host.props?.onPress !== 'function') continue
		try {
			host.props.onPress()
		} catch {
			// A press that needs the wheel or a link is not this check's business.
		}
		runTimers(world, 20)
	}
	assert.equal(
		callsTo(world.nativeCalls, CLEAR).length,
		0,
		'a press on the screen cleared the bubble',
	)
})

check('the preview never paints a text colour of its own', () => {
	// The bubble paints no text colour at all any more, so the preview must not either:
	// whatever his own plugin does to the text is what he sees.
	const world = makeWorld({ saved: { colour: '#FF0000' } })
	const tree = render(world.exported.SettingsComponent({}))
	const texts_ = hosts(tree).filter(
		node => node.type === 'Text' && JSON.stringify(node.props?.children)?.includes('Are we still on for tonight'),
	)
	assert.ok(texts_.length > 0, 'the preview text is not on the screen')
	for (const node of texts_) {
		const style = Array.isArray(node.props.style) ? node.props.style : [node.props.style]
		assert.equal(
			style.some(one => one && typeof one === 'object' && 'color' in one && one.color !== '#F2F3F5'),
			false,
			'the preview set a text colour',
		)
	}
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

const STATUS_LINE =
	"bubble status: binds=12 dressed=10 bare~=2 pushes=2 revived=2 rechecks=0 rejects[] bindExits[] bodyField=content bodySample='hi there' strings=ok recycler=ok attachListener=ok"

/** The log as a copy would hand it over, by pressing only the Copy log row. */
function pressCopy(world) {
	const copy = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Copy log'),
	)
	assert.ok(copy, 'there is no Copy log row')
	copy.props.onPress()
	return world.clipboard[world.clipboard.length - 1] ?? ''
}

check('the jar status is logged once at start, right after the first push, word for word', () => {
	const world = makeWorld()
	const lines = pressCopy(world).split('\n')
	const statuses = lines.filter(line => line.endsWith(STATUS_LINE))
	// Two: the one the start logs, and the one the copy logs just before it copies.
	assert.equal(statuses.length, 2, `the status is on the log ${statuses.length} times, not twice`)
	assert.equal(lines[lines.length - 1], statuses[1], 'the copied log does not end with the status')

	// The start's one sits right after the line that says the style went out.
	const push = lines.findIndex(line => line.includes('bubble: on, sent to the jar'))
	assert.ok(push >= 0, 'the push line is not on the log')
	assert.ok(
		lines[push + 1].endsWith(STATUS_LINE),
		`the status does not follow the push line: ${lines[push + 1]}`,
	)
	// Verbatim: nothing added, nothing trimmed.
	assert.equal(statuses[0].slice(statuses[0].indexOf('bubble status:')), STATUS_LINE)

	// And it was asked for right after the push, not later.
	const calls = world.nativeCalls.map(call => call.name)
	assert.equal(
		calls.indexOf('com.z3em99.test.status'),
		calls.indexOf('com.z3em99.test.setStyle') + 1,
		'the status was not asked for right after the push',
	)
})

check('the status is logged again immediately before the log is copied', () => {
	const world = makeWorld()
	const before = world.nativeCalls.filter(
		call => call.name === 'com.z3em99.test.status',
	).length
	assert.equal(before, 1, 'the start did not log the status once')

	const copied = pressCopy(world)
	const after = world.nativeCalls.filter(
		call => call.name === 'com.z3em99.test.status',
	).length
	assert.equal(after, 2, 'the copy did not ask the jar for its status')
	assert.ok(copied.includes('bubble status: binds=12'), 'the copied log has no status line')
	// It is the last line, because it is logged immediately before the copy.
	assert.ok(copied.split('\n').at(-1).endsWith(STATUS_LINE), 'the status is not the last line')
})

check('a jar that cannot answer says so instead of swallowing it', () => {
	const failed = makeWorld({
		statusImpl: () => {
			throw new Error('no such method')
		},
	})
	assert.ok(
		pressCopy(failed).includes('bubble status failed: no such method'),
		'a throwing status call left no line',
	)

	const empty = makeWorld({ statusImpl: () => null })
	assert.ok(
		pressCopy(empty).includes('bubble status: the jar answered with nothing'),
		'an empty answer left no line',
	)
})

check('a jar that cannot answer says so instead of swallowing it', () => {
	const failed = makeWorld({
		statusImpl: () => {
			throw new Error('no such method')
		},
	})
	assert.ok(
		logAfterStart(failed).includes('bubble status failed: no such method'),
		'a throwing status call left no line',
	)

	const empty = makeWorld({ statusImpl: () => null })
	assert.ok(
		logAfterStart(empty).includes('bubble status: the jar answered with nothing'),
		'an empty answer left no line',
	)
})

check('the style is sent once at start, then looked at again once, and nothing else', () => {
	// The style goes to the jar once at start, marked as the first. The jar skips a
	// bind whose text is not final yet, and a row it skipped waits for Discord to bind
	// it again, which took two to ten seconds on his phone. One second push asks the
	// jar to look at the rows it holds once more, as a change, and it is the only
	// timer the plugin sets.
	const world = makeWorld()
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	assert.equal(before, 1, `the style was sent ${before} times at start`)
	assert.equal(world.timers.length, 1, `${world.timers.length} timers were set at start`)
	assert.ok(world.timers[0].ms > 0 && world.timers[0].ms <= 5000, `the timer is ${world.timers[0].ms}ms`)

	runTimers(world)
	const all = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(all.length, 2, `the second look made ${all.length} style calls`)
	assert.equal(JSON.parse(all[1].args[0]).initial, false, 'the second look was marked as the first')
	assert.equal(world.timers.length, 1, 'the second look set another timer')
})

check('a stopped plugin clears the second look', () => {
	const world = makeWorld()
	for (const fn of world.cleanups) fn()
	assert.equal(world.timers[0].cleared, true, 'the timer survived a stop')
	runTimers(world)
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'a stopped plugin still pushed')
})

check('the start line says whether the client started the plugin late', () => {
	const early = makeWorld()
	assert.equal(
		logAfterStart(early).includes('started late'),
		false,
		'an early start was called late',
	)
	const late = makeWorld({ lateStart: true })
	assert.ok(
		logAfterStart(late).includes('started late'),
		'a late start does not say so, so his log cannot answer it',
	)
})

check('stop runs its cleanups without throwing', () => {
	const { cleanups } = makeWorld()
	for (const fn of cleanups) fn()
})

/* ------------------------------------------------------- saving a style --- */

/** The chip for a style, on the settings screen. */
function chip(world, name) {
	return hosts(world.exported.SettingsComponent({})).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes(name),
	)
}

check('a style he picks is written through the client\u2019s storage, not just memory', () => {
	// The client's storage is a cache plus a write, and `cache` is not the write. 1.2.53
	// assigned cache and never called set, so the file still held the defaults at the
	// next launch and he had to pick the style again. This holds the plugin to `set`.
	const world = makeWorld()
	const aurora = chip(world, 'Aurora')
	assert.ok(aurora, 'Aurora is not on the screen')
	aurora.props.onPress()

	// The write waits a quarter of a second, so a drag is one write; nothing yet.
	assert.equal(world.storage.writes.length, 0, 'a write went out before the wait was over')
	runTimers(world)

	assert.equal(world.storage.writes.length, 1, `${world.storage.writes.length} writes reached the storage`)
	const written = world.storage.writes[0]
	assert.equal(written.preset, 'aurora', 'the style was not in what was written')
	assert.equal(written.colour, '#60A5FA', 'the style\u2019s colour was not written with it')
})

check('what was written is what the next launch starts with', () => {
	// The whole point: pick a style, then start again from the storage the pick left
	// behind. The bubble has to come up on that style, not on the default.
	const first = makeWorld()
	chip(first, 'Aurora').props.onPress()
	runTimers(first)
	const saved = first.storage.writes.at(-1)
	assert.ok(saved, 'nothing was written to reload from')

	const second = makeWorld({ saved })
	const style = JSON.parse(callsTo(second.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(style.color, '#60A5FA', 'the style did not survive the launch')
	assert.equal(style.mineColor, '#60A5FA', 'the two colours came apart on the next launch')
	assert.deepEqual(style.mineGradient, ['#60A5FA', '#A78BFA'], 'the gradient did not survive')
	assert.equal(style.pattern, '', 'a plain style came back with a shape')
})

check('a solid style and a colour of his own survive a launch too', () => {
	const first = makeWorld()
	chip(first, 'Mango').props.onPress()
	runTimers(first)
	const second = makeWorld({ saved: first.storage.writes.at(-1) })
	const mango = JSON.parse(callsTo(second.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(mango.color, '#F59E0B', 'the solid style did not survive')
	assert.deepEqual(mango.mineGradient, [], 'a solid style came back with a gradient')

	const third = makeWorld()
	chip(third, 'Aurora').props.onPress()
	const wheel = hosts(third.exported.SettingsComponent({})).find(
		node => typeof node.props?.onPick === 'function',
	)
	assert.ok(wheel, 'there is no colour wheel')
	wheel.props.onPick('#123456')
	runTimers(third)
	const fourth = makeWorld({ saved: third.storage.writes.at(-1) })
	const own = JSON.parse(callsTo(fourth.nativeCalls, SET_STYLE)[0].args[0])
	assert.equal(own.color, '#123456', 'a colour he picked by hand did not survive')
	assert.deepEqual(own.mineGradient, [], 'the old style\u2019s gradient came back with his colour')
})

check('a storage that finishes loading after start gets the style sent again', () => {
	// A cold start can run before the file has been read. The first push then carries
	// the defaults, and without a second one the rows would stay default until he
	// touched something, which looks exactly like the style not being saved.
	const world = makeWorld({
		storageLoaded: false,
		lateSaved: { preset: 'aurora', colour: '#60A5FA' },
	})
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'start did not push once')
	return Promise.resolve()
		.then(() => Promise.resolve())
		.then(() => Promise.resolve())
		.then(() => {
			const all = callsTo(world.nativeCalls, SET_STYLE)
			assert.equal(all.length, 2, `the late load made ${all.length} pushes, not two`)
			const last = JSON.parse(all[1].args[0])
			assert.equal(last.mineColor, '#60A5FA', 'the late load did not reach the jar')
			assert.equal(last.initial, false, 'the late push was marked as the first style')
		})
})

/* ------------------------------------------------------------- swatches --- */

check('a swatch shows the style it stands for, not two flat halves', () => {
	// The grid used to draw a gradient as two blocks, the first stop and the last, with
	// a hard edge down the middle, and drew no pattern at all. A swatch has to show the
	// style he is choosing, so these read one swatch at a time: its own chip, and
	// nothing else on the screen.
	const swatchOf = name => {
		const world = makeWorld()
		const node = hosts(world.exported.SettingsComponent({})).find(
			chipNode =>
				typeof chipNode.props?.onPress === 'function' && texts(chipNode).includes(name),
		)
		assert.ok(node, `there is no "${name}" chip on the screen`)
		return hosts(render(node))
	}

	// A gradient: one ramp of many steps, not two blocks.
	const ramp = bandsIn(swatchOf('Aurora'))
	assert.ok(ramp.length >= 16, `the gradient swatch has ${ramp.length} steps`)
	const colours = new Set(ramp.map(node => node.props.style.backgroundColor))
	assert.ok(colours.size >= 8, `the gradient swatch has only ${colours.size} colours`)

	// A drawn style: its pattern, in its accent, over the colour.
	const panda = swatchOf('Panda').filter(
		node =>
			node.props?.style?.position === 'absolute' &&
			Array.isArray(node.props?.style?.transform),
	)
	assert.ok(panda.length >= 3, `the drawn swatch has ${panda.length} shapes`)
	const shapeColours = new Set(panda.map(node => node.props.style.backgroundColor))
	assert.equal(shapeColours.size, 1, 'a drawn swatch mixes shape colours')
	assert.equal([...shapeColours][0], '#9AA0A8', 'the swatch shapes are not the accent colour')

	// A solid style: one flat colour, no ramp, no shapes.
	const mango = swatchOf('Mango')
	assert.equal(bandsIn(mango).length, 0, 'a solid style drew a ramp in its swatch')
	assert.equal(
		mango.filter(
			node =>
				node.props?.style?.position === 'absolute' &&
				Array.isArray(node.props?.style?.transform),
		).length,
		0,
		'a solid style drew shapes in its swatch',
	)
	// The flat fill is a style array (the shared block plus the colour), so read the
	// colour out of the array rather than off one object.
	const painted = mango
		.map(node =>
			Array.isArray(node.props?.style)
				? node.props.style.map(part => part?.backgroundColor).filter(Boolean).at(-1)
				: node.props?.style?.backgroundColor,
		)
		.filter(Boolean)
	assert.ok(painted.includes('#F59E0B'), 'the solid swatch is not the style\u2019s colour')
})

check('a slider step does not rebuild the style swatches', () => {
	// This is the delay he felt on every slider. The screen redraws on each step of a
	// drag, and each redraw used to rebuild all forty-four swatches - sixteen bands and
	// the pattern's shapes each. The swatch element is now made once per style and
	// handed back unchanged, so React does not walk that subtree at all; only the
	// selection ring, a separate element, changes when he picks a style.
	const world = makeWorld()
	const screenOf = () => world.exported.SettingsComponent({})
	const chipOf = name =>
		hosts(screenOf()).find(
			node => typeof node.props?.onPress === 'function' && texts(node).includes(name),
		)
	const boxOf = name => chipOf(name).props.children[0]
	const swatchOf = name => boxOf(name).props.children[0]
	const ringOf = name => boxOf(name).props.children[1] ?? null

	const before = swatchOf('Panda')
	const radius = hosts(screenOf()).find(node => node.props?.label === 'Radius')
	assert.ok(radius, 'the radius slider is not on the screen')
	radius.props.onChange(28)

	assert.equal(swatchOf('Panda'), before, 'a slider step rebuilt the swatch')

	// And the ring still follows what he has picked: off, then on.
	assert.equal(ringOf('Panda'), null, 'an unpicked style shows a ring')
	const panda = chipOf('Panda')
	panda.props.onPress()
	assert.ok(ringOf('Panda'), 'the picked style has no ring')
	assert.equal(ringOf('Aurora'), null, 'a style he did not pick has a ring')
	// Picking changed the selection, not the swatch itself.
	assert.equal(swatchOf('Panda'), before, 'picking a style rebuilt its swatch')
})

check('a drag is quiet, and the jar hears one value when the finger comes up', () => {
	// Every step of a drag used to be a synchronous native call that made the jar repaint
	// the rows, on the same thread that draws his finger. That call is off the drag now:
	// the preview follows his finger through the state, and one push lands on the value
	// he let go at.
	const world = makeWorld()
	const radius = hosts(world.exported.SettingsComponent({})).find(
		node => node.props?.label === 'Radius',
	)
	assert.ok(radius, 'the radius slider is not on the screen')
	const before = callsTo(world.nativeCalls, SET_STYLE).length

	for (let value = 17; value <= 26; value++) {
		radius.props.onChange(value)
		runTimers(world, 20)
	}
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		before,
		'a push went out in the middle of the drag',
	)

	radius.props.onRelease()
	const pushes = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(pushes.length, before + 1, `${pushes.length - before} pushes for one drag`)
	assert.equal(JSON.parse(pushes.at(-1).args[0]).radius, 26, 'the last value did not go out')

	// And the log says what the drag cost, so the next report is measured, not guessed.
	const line = pressCopy(world)
		.split('\n')
		.filter(entry => entry.includes('settings: drag took'))
		.at(-1)
	assert.ok(line, 'the drag left no timing line in the log')
	assert.match(
		line,
		/settings: drag took \d+ms, 10 changes, tree \d+ms in \d+ builds?, units \d+ new of \d+, handlers \d+ms, pushes 1 \(\d+ms, last \d+ms\), gaps \d+ms avg \/ \d+ms max, js lag \d+ms max, picture \d+x$/,
		`the timing line does not carry the numbers: ${line}`,
	)
})

check('the slider is the client\'s own, the way Transparent Chat draws one', () => {
	// His own plugin is smooth because its sliders are design.Design.Slider: the track is
	// native, the finger never leaves the UI thread, and only values come back. This one
	// was a PanResponder on a plain view, so every step of a drag was a JS callback.
	const world = makeWorld()
	// Rendered, not just built: the slider is a component, and the client's slider is
	// drawn inside it.
	const tree = render(world.exported.SettingsComponent({}))
	const drawn = world.clientSliders.find(props => props.accessibilityLabel === 'Radius')
	assert.ok(drawn, 'the radius slider was never drawn by the client')

	for (const [key, want] of [
		['minimumValue', 0],
		['minValue', 0],
		['maximumValue', 34],
		['maxValue', 34],
		['step', 1],
		['value', 16],
		['accessibilityLabel', 'Radius'],
	]) {
		assert.equal(drawn[key], want, `${key} is ${drawn[key]}, not ${want}`)
	}
	// Both spellings the client has shipped under, as Transparent Chat passes them.
	assert.equal(typeof drawn.onValueChange, 'function', 'no onValueChange')
	assert.equal(typeof drawn.onChange, 'function', 'no onChange')
	assert.equal(typeof drawn.onSlidingComplete, 'function', 'no onSlidingComplete')

	// The old track is not on the screen when the client has a slider of its own.
	const tracks = hosts(tree).filter(node => typeof node.props?.onLayout === 'function')
	assert.equal(tracks.length, 0, 'the hand-drawn track is still there')
})

check('a drag on the client slider pushes once, and the preview follows every step', () => {
	const world = makeWorld()
	render(world.exported.SettingsComponent({}))
	const slider = () => world.clientSliders.find(props => props.accessibilityLabel === 'Radius')
	assert.ok(slider(), 'the radius slider was never drawn')

	const before = callsTo(world.nativeCalls, SET_STYLE).length
	const draws = world.stateCalls.length

	// Every value the client reports moves the preview, and none of them pushes.
	for (const value of [17, 18, 19, 20]) {
		slider().onValueChange(value)
	}
	assert.ok(world.stateCalls.length >= draws + 4, 'the preview did not follow the drag')
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		before,
		'a push went out in the middle of the drag',
	)

	// The client says the gesture is over: one push, on the value he stopped at.
	slider().onSlidingComplete(20)
	const pushes = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(pushes.length, before + 1, `${pushes.length - before} pushes for one drag`)
	assert.equal(JSON.parse(pushes.at(-1).args[0]).radius, 20, 'the last value did not go out')

	// And the delay that ends a gesture the client never ends still fires once.
	runTimers(world, 400)
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		before + 1,
		'the gesture ended twice',
	)
})

check('a client slider that never says it is finished still ends the gesture', () => {
	const world = makeWorld()
	render(world.exported.SettingsComponent({}))
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	world.clientSliders.find(props => props.accessibilityLabel === 'Radius').onValueChange(22)

	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, before, 'a push went out at once')
	runTimers(world, 400)
	const pushes = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(pushes.length, before + 1, `${pushes.length - before} pushes for one value`)
	assert.equal(JSON.parse(pushes.at(-1).args[0]).radius, 22, 'the value did not go out')
})

check('a slider step rebuilds the preview and its own row, and nothing else', () => {
	// The hang: every step of a drag rebuilt the whole screen, 1153 elements, and the
	// style grid alone is 933 of them. Each piece is now built once and kept until a
	// value it shows changes, so React gets the identical object back for everything a
	// step did not touch and skips those subtrees. Identity is the proof: the same
	// object across two builds is a subtree React does not reconcile.
	const world = makeWorld()
	// Two views of one build: the raw element tree still has the slider elements on it,
	// and the rendered tree has what the preview component expands into.
	const draw = () => {
		const element = world.exported.SettingsComponent({})
		return { element, tree: render(element) }
	}
	const find = (nodes, test) => hosts(nodes).find(test)
	const grid = build => find(build.element, node => node.props?.style?.flexWrap === 'wrap')
	// The preview component's own element: identical props are an identical element,
	// and React bails out of a component whose element it was handed twice.
	const preview = build =>
		find(
			build.element,
			node => node.props?.current && typeof node.props.current.radius === 'number',
		)
	const radiusRow = build => find(build.element, node => node.props?.label === 'Radius')

	const first = draw()
	const grid1 = grid(first)
	const preview1 = preview(first)
	const row1 = radiusRow(first)
	assert.ok(grid1 && preview1 && row1, 'the screen is missing the grid, the preview or the radius row')

	// A host redraw with nothing changed hands every element back untouched.
	const same = draw()
	assert.equal(grid(same), grid1, 'a redraw rebuilt the style grid')
	assert.equal(preview(same), preview1, 'a redraw rebuilt the preview')
	assert.equal(radiusRow(same), row1, 'a redraw rebuilt a slider row')

	// A radius step rebuilds the two things that must follow the value, and leaves the
	// grid alone.
	radiusRow(first).props.onChange(20)
	const after = draw()
	assert.notEqual(radiusRow(after), row1, 'the radius row did not follow the value')
	assert.notEqual(preview(after), preview1, 'the preview did not follow the value')
	assert.equal(grid(after), grid1, 'a radius step rebuilt the style grid')
})

check('Set puts the picture in charge: it takes the style off and applies the link', async () => {
	// A picked style brings a pattern and gradient stops, and those are painted over the
	// fill, so a picture looked like it did nothing until he set the colour back to
	// Default by hand. Set does that itself now.
	const world = makeWorld({ saved: { preset: 'mango', colour: '#F59E0B', colourB: '#DB2777' } })
	const tree = world.exported.SettingsComponent({})
	const field = hosts(tree).find(node => node.props?.placeholder === 'Paste an image link')
	const set = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Set'),
	)
	assert.ok(field && set, 'the picture field or its Set button is missing')

	field.props.onChangeText('https://example.test/cat.jpg')
	set.props.onPress()
	await settle()

	const saved = world.storage.cache
	assert.equal(saved.imageUrl, 'https://example.test/cat.jpg', 'the link was not applied')
	assert.equal(saved.preset, 'default', 'the style was not taken off')
	assert.equal(saved.colourB, '', 'the second colour survived the picture')
	const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.pattern, '', 'a pattern is still painted over the picture')
	assert.deepEqual(style.mineGradient, [], 'a gradient is still painted over the picture')
	assert.equal(style.imageUrl, 'https://example.test/cat.jpg', 'the picture did not reach the jar')

	// An emptied field applies as a clear, and leaves the colour alone.
	const cleared = makeWorld({ saved: { imageUrl: 'https://example.test/cat.jpg', preset: 'pulse' } })
	const clearTree = cleared.exported.SettingsComponent({})
	const clearField = hosts(clearTree).find(
		node => node.props?.placeholder === 'Paste an image link',
	)
	const clearSet = hosts(clearTree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Set'),
	)
	clearField.props.onChangeText('')
	clearSet.props.onPress()
	await settle()
	assert.equal(cleared.storage.cache.imageUrl, '', 'an empty field did not clear the picture')
	assert.equal(cleared.storage.cache.preset, 'pulse', 'clearing a picture changed the style')
})

check('a GIF or a broken link is refused with a reason, and nothing is applied', async () => {
	// His two rules, checked before anything changes: no GIF, and nothing over a megabyte.
	// A refusal has to say why on the screen; doing nothing silently is what he complained
	// about. The harness has no fetch, so the network rules are checked in run.mjs and
	// what is checked here is the wiring: a refused link changes nothing and writes a line.
	const world = makeWorld({ saved: { imageUrl: '', preset: 'pulse' } })
	const tree = world.exported.SettingsComponent({})
	const field = hosts(tree).find(node => node.props?.placeholder === 'Paste an image link')
	const set = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Set'),
	)
	assert.ok(field && set, 'the picture field or its Set button is missing')

	const drawsBefore = world.stateCalls.length
	field.props.onChangeText('https://example.test/loop.gif')
	set.props.onPress()
	await settle()

	assert.equal(world.storage.cache.imageUrl ?? '', '', 'a GIF was applied')
	assert.equal(world.storage.cache.preset, 'pulse', 'a refused link changed the style')
	assert.ok(world.stateCalls.length > drawsBefore, 'a refused link said nothing on the screen')

	// A link that is not a link is refused the same way, without asking anyone.
	field.props.onChangeText('cat.jpg')
	set.props.onPress()
	await settle()
	assert.equal(world.storage.cache.imageUrl ?? '', '', 'a link with no scheme was applied')
})

check('a picture takes the fill transparency, like a colour does', () => {
	// The picture is the fill, so the transparency slider is the picture's too.
	const pictureAt = fill => {
		const world = makeWorld({
			saved: { imageUrl: 'https://example.test/cat.jpg', preset: 'default', fill },
		})
		const image = hosts(render(world.exported.SettingsComponent({}))).find(
			node =>
				node.type === 'Image' &&
				node.props?.source?.uri === 'https://example.test/cat.jpg' &&
				Array.isArray(node.props?.style),
		)
		assert.ok(image, `no picture in the preview at fill ${fill}`)
		return styleOf(image).opacity
	}

	assert.equal(pictureAt(0), 1, 'a solid picture is not solid')
	assert.equal(pictureAt(60), 0.4, 'the picture does not follow the fill')
	assert.equal(pictureAt(100), 0, 'a fully transparent picture is still drawn')
})

check('a cached control still works on a second visit to the screen', () => {
	// The pieces are kept between builds, and the second visit to this screen is a
	// second component instance: a kept piece holds the handler it was built with, so
	// every handler reaches the screen through a live pointer instead of closing over
	// the instance that built it.
	const world = makeWorld()
	const first = world.exported.SettingsComponent({})
	world.exported.SettingsComponent({}) // the second visit

	const radius = hosts(first).find(node => node.props?.label === 'Radius')
	assert.ok(radius, 'the radius row is not on the screen')
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	radius.props.onChange(21)
	radius.props.onRelease()

	const pushes = callsTo(world.nativeCalls, SET_STYLE)
	assert.equal(pushes.length, before + 1, 'a kept control stopped working after a second visit')
	assert.equal(JSON.parse(pushes.at(-1).args[0]).radius, 21, 'the value did not reach the jar')
})

check('a tap pushes at once and writes no timing line', () => {
	// A tap has no drag to wait for, so it goes out in the handler. It writes no log
	// line either: his log is what he copies and sends, and a line per chip would bury
	// the drag measurements it is meant to carry.
	const world = makeWorld()
	const tree = world.exported.SettingsComponent({})
	const chip = hosts(tree).find(
		node => typeof node.props?.onPress === 'function' && texts(node).includes('Panda'),
	)
	assert.ok(chip, 'the Panda style is not on the screen')
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	chip.props.onPress()

	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, before + 1, 'a tap did not push')
	const timing = pressCopy(world)
		.split('\n')
		.filter(entry => /settings: (tap|drag) took/.test(entry))
	assert.equal(timing.length, 0, `a single tap wrote a timing line: ${timing[0]}`)
})

check('a drag cut off before it ends never reaches the jar', () => {
	// A plugin that stops mid-drag must not push afterwards: the change is in the
	// settings, and the next launch reads it from there.
	const world = makeWorld()
	const radius = hosts(world.exported.SettingsComponent({})).find(
		node => node.props?.label === 'Radius',
	)
	const before = callsTo(world.nativeCalls, SET_STYLE).length
	radius.props.onChange(30)
	for (const fn of world.cleanups) fn()

	runTimers(world, 20)
	assert.equal(
		callsTo(world.nativeCalls, SET_STYLE).length,
		before,
		'a stopped plugin still pushed its unfinished drag',
	)
})

check('the preview draws a pattern at the size a bubble draws it', () => {
	// The jar now sizes a pattern by min(pill height, text * 1.6, 24 dp) instead of
	// min(height, 44 dp), which let the shapes grow to the height of a tall bubble. The
	// preview has to use the same rule, or it shows a bubble he will not get.
	const shapesOf = preset => {
		const world = makeWorld({ saved: { preset } })
		return previewNodes(world).filter(
			node =>
				node.props?.style?.position === 'absolute' &&
				Array.isArray(node.props?.style?.transform),
		)
	}

	// Autumn's leaves are 8 x 13 dp against the 44 dp the shapes were drawn for, and the
	// unit at the default padding is text * 1.6 = 18.4 dp, so 8 -> 3 and 13 -> 5.
	const leaves = shapesOf('autumn')
	assert.ok(leaves.length >= 3, `the preview drew ${leaves.length} leaves`)
	for (const leaf of leaves) {
		assert.equal(leaf.props.style.width, 3, 'a leaf is the wrong width')
		assert.equal(leaf.props.style.height, 5, 'a leaf is the wrong height')
	}

	// And nothing it draws is bigger than the rule allows.
	for (const shape of shapesOf('panda')) {
		assert.ok(shape.props.style.width <= 24 && shape.props.style.height <= 24)
	}
})

/* -------------------------------------------------- messages without text --- */

/** A press row on the settings screen, found by the label it shows. */
/** Every flag drawn from the list's own data, wherever it is on the screen. */
function flagImages(tree) {
	return hosts(tree).filter(
		node =>
			node.type === 'Image' &&
			String(node.props?.source?.uri ?? '').startsWith('data:image/png'),
	)
}

/** The country rows of the picker: a pressable with a flag drawn in it. */
function countryRows(tree) {
	return hosts(tree).filter(
		node =>
			node.type === 'Pressable' &&
			hosts(node).some(
				child =>
					child.type === 'Image' &&
					String(child.props?.source?.uri ?? '').startsWith('data:image/png'),
			),
	)
}

/** Scrolls the picker a chunk at a time until `name` is built. */
function scrollToName(world, name) {
	for (let i = 0; i < 20; i += 1) {
		if (texts(screen(world)).includes(name)) return true
		scrollFlags(world, 100000)
	}
	return texts(screen(world)).includes(name)
}

/** Scrolls the picker to a page offset, the way the client reports one. */
function scrollFlags(world, y) {
	const scroller = hosts(screen(world)).find(
		node => node.type === 'ScrollView' && typeof node.props?.onScroll === 'function',
	)
	assert.ok(scroller, 'the picker has no scroll handler')
	// At the end of the content, which is where the next chunk is asked for.
	scroller.props.onScroll({
		nativeEvent: {
			contentOffset: { y },
			layoutMeasurement: { height: 720 },
			contentSize: { height: y + 720 },
		},
	})
}

/** The Gradient switch on the text colour page. */
function gradientSwitch(tree) {
	const node = hosts(tree).find(host => host.type === 'Switch')
	assert.ok(node, 'the page has no Gradient switch')
	return node
}

/** The eight quick colours on the text colour page, in the order they are drawn. */
function quickSwatches(tree) {
	return hosts(tree).filter(
		node =>
			node.type === 'Pressable' &&
			styleOf(node).borderRadius === 11 &&
			/^#[0-9A-F]{6}$/.test(String(styleOf(node).backgroundColor ?? '')),
	)
}

function pressRow(world, label) {
	return hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === label,
	)
}

check('the media switches are either both working on the screen or both absent', () => {
	// The rule he holds every control to: a switch that changes nothing is worse than
	// no switch. A jar that cannot dress a row with no text in it (a sticker, a
	// picture, a message that is only emoji) cannot honour either one, so the two
	// must not be on the screen at all until it can - and the style must not claim
	// them on either. When a jar does take the two keys, both rows appear together
	// and each one reaches the jar on its own.
	const world = makeWorld()
	const images = pressRow(world, 'Images')
	const stickers = pressRow(world, 'Stickers and emojis')

	assert.equal(
		Boolean(images),
		Boolean(stickers),
		'one media switch is on the screen and the other is not',
	)

	if (!images) {
		const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
		assert.equal(style.mediaImages, false, 'a hidden pictures switch is on in the style')
		assert.equal(style.mediaStickers, false, 'a hidden stickers switch is on in the style')
		return
	}

	for (const label of ['Images', 'Stickers and emojis']) {
		assert.equal(texts(pressRow(world, label)).at(-1), 'Off', `"${label}" does not start Off`)
	}

	images.props.onPress()
	let style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.mediaImages, true, 'the pictures switch did not reach the jar')
	assert.equal(style.mediaStickers, false, 'the pictures switch took stickers with it')
	assert.equal(texts(pressRow(world, 'Images')).at(-1), 'On', 'the row still shows Off')

	pressRow(world, 'Stickers and emojis').props.onPress()
	style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.mediaStickers, true, 'the stickers switch did not reach the jar')
	assert.equal(style.mediaImages, true, 'the pictures switch came back off')

	pressRow(world, 'Images').props.onPress()
	style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE).at(-1).args[0])
	assert.equal(style.mediaImages, false, 'the pictures switch did not turn off')
	assert.equal(style.mediaStickers, true, 'turning pictures off turned stickers off too')
})

check('a storage that cannot say yes leaves both switches off', () => {
	// An older save has no such field at all, and a hand-edited one may hold anything.
	// Only a real true turns a switch on, so a stray value cannot start dressing rows
	// the jar was never asked about.
	for (const saved of [{}, { mediaImages: 'yes', mediaStickers: 1 }]) {
		const world = makeWorld({ saved })
		const style = JSON.parse(callsTo(world.nativeCalls, SET_STYLE)[0].args[0])
		assert.equal(style.mediaImages, false, `pictures were on from ${JSON.stringify(saved)}`)
		assert.equal(style.mediaStickers, false, `stickers were on from ${JSON.stringify(saved)}`)
	}
})

/* ------------------------------------------------------------- reload --- */

check('a start after the client\u2019s own asks for a reload, once', () => {
	// He turns the plugin on from the plugins screen, so the client starts it after
	// its own startup. The rows already on screen were drawn before the jar was
	// there, and the jar only reaches a row when Discord builds it, so this is the
	// one start that needs a reload. The ask is the client's own: it flags the
	// plugin and the client raises its own Reload Required alert.
	const world = makeWorld({ lateStart: true })
	assert.equal(world.reloads.length, 1, `the client was asked ${world.reloads.length} times`)
	assert.ok(
		logAfterStart(world).includes('reload: asked the client for one'),
		'the log does not say the reload was asked for',
	)
})

check('a launch start never asks for a reload', () => {
	// An already-enabled plugin at launch has nothing waiting for it: the jar is
	// started before the chat is drawn. Asking there would be a prompt on every
	// launch of a plugin that is working.
	const world = makeWorld()
	assert.equal(world.reloads.length, 0, 'a launch start asked for a reload')
	assert.equal(
		logAfterStart(world).includes('reload:'),
		false,
		'a launch start wrote a reload line',
	)
})

check('the ask is not repeated by a redraw, a setting or the second look', () => {
	// The client keeps the flag until the reload, so the prompt cannot come back
	// while he uses the plugin. This holds the script to asking exactly once even
	// when the screen is drawn and settings change underneath it.
	const world = makeWorld({ lateStart: true })
	for (let draw = 0; draw < 10; draw++) render(world.exported.SettingsComponent({}))

	const radius = hosts(world.exported.SettingsComponent({})).find(
		node => node.props?.label === 'Radius',
	)
	assert.ok(radius, 'the radius row is not on the screen')
	radius.props.onChange(24)
	runTimers(world)

	assert.equal(world.reloads.length, 1, `the client was asked ${world.reloads.length} times`)
})

check('a late start still does everything the plugin does', () => {
	// The ask is not instead of the work. The style still goes to the jar, the rows
	// are still hooked and the status is still logged, so a plugin he chose not to
	// reload keeps drawing bubbles where it can.
	const world = makeWorld({ lateStart: true })
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'the style was not pushed')
	assert.ok(callsTo(world.nativeCalls, 'com.z3em99.test.status').length >= 1)
	assert.ok(
		logAfterStart(world).includes('rows: every message row is noted for the jar'),
		'the rows were not hooked on a late start',
	)
})

check('a client with no reload flow still starts, and says so once', () => {
	// An older client without requireReload must not lose the plugin over a prompt
	// it cannot draw.
	const world = makeWorld({ lateStart: true, hasRequireReload: false })
	assert.equal(world.reloads.length, 0)
	const copied = logAfterStart(world)
	assert.ok(
		copied.includes('reload: this client has no reload flow, so none was asked for'),
		`the log does not explain the missing prompt: ${copied}`,
	)
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'the style was not pushed')
})

check('a reload ask that throws does not stop the start', () => {
	const world = makeWorld({ lateStart: true, requireReloadThrows: true })
	const copied = logAfterStart(world)
	assert.ok(copied.includes('reload failed: no reload here'), `no failure line: ${copied}`)
	assert.equal(callsTo(world.nativeCalls, SET_STYLE).length, 1, 'the style was not pushed')
})

// Everything that waits on a promise is settled before the count is printed, so a
// failure in one of those checks still fails the run.
await Promise.all(waiting)
if (failures.length > 0) {
	for (const { name, error } of failures) console.error(`not ok  ${name}\n${error?.stack ?? error}`)
	process.exitCode = 1
	console.log(`\n${failures.length} failed of ${checks + failures.length}`)
} else {
	console.log(`\n${checks} checks passed`)
}
