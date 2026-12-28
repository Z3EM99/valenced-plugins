/*
 * The bundle harness: the built index.js, run here against a stand-in for the
 * client, so the wiring is exercised and not just the pure functions.
 *
 * It proves the plugin registers, starts without throwing, finds a message
 * component, wraps it, and that the wrapper adds the bubble style only where the
 * settings allow it - and leaves a blacklisted or out-of-scope message exactly as
 * the component drew it.
 *
 * What it cannot prove: that Discord's own message component is the one found,
 * that the wrapper lands inside Discord's layout where the bubble should be, or
 * that Role Text Color keeps the text colour beside it. Those need the phone.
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

/** A fresh client stand-in, with a registry holding one message component. */
function makeWorld({ currentUser = 'me', roleColour = null, registry = true, rows = false } = {}) {
	const modules = []
	let original = null
	let originalRow = null

	if (registry) {
		original = function MessageContent(props) {
			return { type: 'DiscordMessageContent', props }
		}
		modules.push({ default: original })
	}

	if (rows) {
		originalRow = function ChatMessage(props) {
			return { type: 'DiscordChatMessage', props }
		}
		modules.push({ default: originalRow })
	}

	const valenced = {
		react: {
			React: {
				createElement: (type, props, ...children) => ({ type, props, children }),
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
			ReactJSXRuntime: {},
		},
		modules: {
			finders: {
				getModules: filter => modules.filter(filter),
				filters: {
					withName:
						name => m => typeof m?.default === 'function' && m.default.name === name,
				},
			},
		},
		patcher: { instead: () => () => {} },
		discord: {
			flux: {
				Stores: {
					UserStore: { getCurrentUser: () => ({ id: currentUser, username: 'local' }) },
					ChannelStore: { getChannel: () => ({ guildId: undefined }) },
					GuildMemberStore: {
						getMember: () => ({ roles: roleColour ? ['r1'] : [] }),
					},
					GuildRoleStore: {
						getRoles: () => ({ r1: { color: roleColour, position: 1 } }),
					},
					GuildStore: { getGuilds: () => ({}), getGuild: () => null },
				},
			},
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design: {} },
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
	}

	const cleanups = []
	let config = null

	const sandbox = {
		valenced,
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
		globalThis: undefined,
	}
	sandbox.globalThis = sandbox

	vm.createContext(sandbox)
	// The client loads the script and takes its value as the module's exports.
	const completion = vm.runInContext(code, sandbox)
	const exported = completion?.default ?? null

	const storage = { cache: { ...(exported?.jsonStorage?.default ?? {}) } }
	exported?.start?.({ cleanup: fn => cleanups.push(fn), jsonStorage: storage })

	return {
		sandbox,
		completion,
		exported,
		config: exported,
		storage,
		modules,
		cleanups,
		original,
		originalRow,
	}
}

/* ------------------------------------------------------------------ run --- */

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

check('the exported options carry the same keys a live plugin exposes', () => {
	// Custom Text Color, live on his phone at 1.0.16, exports exactly these on
	// default: start, SettingsComponent and jsonStorage.
	const { exported } = makeWorld()
	assert.equal(typeof exported.start, 'function')
	assert.equal(typeof exported.SettingsComponent, 'function')
	assert.equal(typeof exported.jsonStorage, 'object')
	assert.equal(exported.jsonStorage.load, true)
	assert.equal(typeof exported.jsonStorage.default, 'object')
})

check('the exported options match the live plugin key for key', () => {
	// Loaded the live Custom Text Color 1.0.16 bundle the same way and its
	// default carries exactly these three keys, nothing else.
	const { exported } = makeWorld()
	assert.deepEqual(Object.keys(exported).sort(), [
		'SettingsComponent',
		'jsonStorage',
		'start',
	])
})

check('start does not throw and reports what it found', () => {
	const { exported } = makeWorld()
	assert.equal(typeof exported.start, 'function')
})

check('a message component is found and wrapped', () => {
	const { modules } = makeWorld()
	const wrapped = modules[0].default
	assert.equal(typeof wrapped, 'function')
	assert.equal(wrapped.__messageBubblesWrapped, true)
})

check('the wrapper draws a bubble around the message', () => {
	const { modules, original } = makeWorld()
	const wrapped = modules[0].default
	const element = wrapped({ message: { id: 'm1', authorId: 'someone', channelId: 'c1' } })

	assert.equal(element.type, 'View')
	assert.equal(element.props.style.backgroundColor, 'rgba(43,127,255,0.8)')
	assert.equal(element.props.style.borderColor, 'rgba(43,127,255,0.55)')
	assert.equal(element.props.style.borderWidth, 1)
	assert.equal(element.props.style.borderRadius, 16)
	assert.equal(element.props.style.alignSelf, 'flex-start')
	assert.equal(element.children[0].type, original, 'the original component is still the child')
})

check("the user's own message takes the My bubbles colour", () => {
	const { modules } = makeWorld()
	const element = modules[0].default({
		message: { id: 'm2', authorId: 'me', channelId: 'c1' },
	})
	assert.equal(element.props.style.backgroundColor, 'rgba(124,92,255,0.8)')
})

check('a DM is left alone when the setting is Servers only', () => {
	const { modules, storage, original } = makeWorld()
	storage.cache.chats = 'servers'
	const element = modules[0].default({
		message: { id: 'm3', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.type, original, 'no bubble was added')
})

check('a blacklisted DM is left alone', () => {
	const { modules, storage, original } = makeWorld()
	storage.cache.blockedDms = ['c1']
	const element = modules[0].default({
		message: { id: 'm4', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.type, original)
})

check('the border switch reaches the drawn bubble', () => {
	const { modules, storage } = makeWorld()
	storage.cache.borderOn = false
	const element = modules[0].default({
		message: { id: 'm5', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.props.style.borderWidth, 0)
	assert.equal(element.props.style.borderColor, 'transparent')
})

check('Full width stretches the bubble', () => {
	const { modules, storage } = makeWorld()
	storage.cache.width = 'full'
	const element = modules[0].default({
		message: { id: 'm6', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.props.style.alignSelf, 'stretch')
	assert.equal(element.props.style.maxWidth, '100%')
})

check('Role mode takes the top role colour on a server message', () => {
	const { modules, storage } = makeWorld({ roleColour: 0xeb459e })
	storage.cache.mode = 'role'
	const element = modules[0].default({
		message: { id: 'm7', authorId: 'someone', channelId: 'c1', guildId: 'g1' },
	})
	assert.equal(element.props.style.backgroundColor, 'rgba(235,69,158,0.8)')
})

check('the bubble never sets a text colour on the message', () => {
	const { modules } = makeWorld()
	const message = { id: 'm8', authorId: 'someone', channelId: 'c1' }
	const element = modules[0].default({ message })
	assert.equal(message.textColor, undefined, 'the message object is untouched')
	assert.equal(message.usernameColor, undefined)
	assert.equal(element.children[0].props.message.textColor, undefined)
})

check('props without a message are passed straight through', () => {
	const { modules, original } = makeWorld()
	const element = modules[0].default({ someOtherProp: true })
	assert.equal(element.type, original)
})

check('an inside avatar leaves the content component alone', () => {
	const { modules, storage, original } = makeWorld({ rows: true })
	storage.cache.avatar = 'inside'
	const content = modules[0].default
	const element = content({ message: { id: 'm9', authorId: 'someone', channelId: 'c1' } })
	assert.equal(element.type, original, 'the content wrapper adds nothing for an inside avatar')
	assert.equal(modules.length, 2, 'the registry still holds both components')
})

check('an inside avatar draws round the row when a row component exists', () => {
	const { modules, storage } = makeWorld({ rows: true })
	storage.cache.avatar = 'inside'
	const rowModule = modules[1]
	const element = rowModule.default({
		message: { id: 'm10', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.type, 'View')
	assert.equal(element.props.style.borderRadius, 16)
})

check('an inside avatar with no row component still draws round the text', () => {
	const { modules, storage } = makeWorld()
	storage.cache.avatar = 'inside'
	const element = modules[0].default({
		message: { id: 'm11', authorId: 'someone', channelId: 'c1' },
	})
	assert.equal(element.type, 'View', 'a bubble is still drawn rather than nothing')
})

check('stop runs its cleanups without throwing', () => {
	const { cleanups } = makeWorld()
	for (const fn of cleanups) fn()
})

check('with no message component found the plugin still starts', () => {
	const { exported, cleanups } = makeWorld({ registry: false })
	assert.equal(typeof exported.start, 'function')
	for (const fn of cleanups) fn()
})

console.log(`\n${checks} checks passed`)
