/*
 * The built script, loaded the way the client loads it.
 *
 * It runs js/index.js in a sandbox with a fake client around it, so what passes here
 * is the file that ships: the exports the client reads, the manifest beside it, the
 * settings page it draws, and what the two rows do.
 *
 *   node harness/bundle.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../js/index.js', import.meta.url), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))

let checks = 0
function check(name, fn) {
	fn()
	checks++
	console.log(`ok  ${name}`)
}

// Children handed positionally win; otherwise whatever came in props stays, which is
// how a lazy component that re-creates its element with props alone keeps its children.
const el = (type, props, ...children) => ({
	type,
	props: {
		...(props ?? {}),
		children:
			children.length === 0
				? (props ?? {}).children
				: children.length === 1
					? children[0]
					: children,
	},
})

/** A client, as much of it as this plugin touches. */
function makeWorld({
	selected = null,
	guilds = null,
	guildRoles = null,
	storeRoles = null,
	member = null,
} = {}) {
	const clipboard = []
	const native = []
	const cleanups = []
	const rowManager = { prototype: { generate: (...args) => args?.[0] } }
	const sandbox = {
		valenced: undefined,
		plugin: value => value,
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
		setTimeout: (fn, ms) => {
			fn()
			return { ms }
		},
		clearTimeout: () => {},
	}
	sandbox.globalThis = sandbox
	vm.createContext(sandbox)
	const completion = vm.runInContext(code, sandbox)
	const exported = completion?.default ?? null

	sandbox.valenced = {
		react: {
			React: {
				createElement: el,
				Fragment: 'Fragment',
				useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
				useMemo: fn => fn(),
				useCallback: fn => fn,
				useRef: value => ({ current: value }),
				useEffect: () => {},
			},
			ReactNative: {
				View: 'View',
				Text: 'Text',
				Pressable: 'Pressable',
				ScrollView: 'ScrollView',
				StyleSheet: { create: sheet => sheet, hairlineWidth: 1 },
			},
		},
		discord: {
			flux: {
				Stores: {
					SelectedGuildStore: { getGuildId: () => selected, getState: () => ({}) },
					GuildStore: {
						getGuilds: () => guilds ?? {},
						getGuild: id =>
							guilds ? (guilds[id] ?? null) : { id: id ?? 'g1', name: 'S', roles: guildRoles ?? {} },
					},
					GuildRoleStore: { getRoles: () => storeRoles ?? {} },
					UserStore: { getCurrentUser: () => ({ id: 'me' }) },
					GuildMemberStore: { getMember: () => member },
				},
			},
			actions: { ToastActionCreators: { open: () => {} } },
		},
		modules: {
			native: {
				callNativeMethodSync: (name, args) => {
					native.push({ name, args })
					return 'native ok'
				},
			},
			finders: {
				getModules: (filter, callback) =>
					filter?.name === 'RowManager' ? callback(rowManager) : undefined,
				filters: { withName: name => ({ name }) },
			},
		},
		patcher: {
			instead: (target, method, replacement) => {
				const original = target[method]
				target[method] = function (args) {
					return replacement.call(this, args, (...params) => original.apply(this, params))
				}
				return () => {
					target[method] = original
				}
			},
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: text => clipboard.push(text) } } },
	}
	exported?.start?.call({}, { cleanup: fn => cleanups.push(fn) })
	return { exported, clipboard, completion, native, cleanups, rowManager }
}

/** Draws a tree the way React would. */
function render(element) {
	if (element == null || typeof element !== 'object') return element
	if (Array.isArray(element)) return element.map(render)
	if (typeof element.type === 'function') return render(element.type(element.props))
	return { type: element.type, props: { ...element.props, children: render(element.props?.children) } }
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

const screen = world => render(world.exported.SettingsComponent({}))

function press(world, label) {
	const row = hosts(screen(world)).find(
		node => typeof node.props?.onPress === 'function' && texts(node)[0] === label,
	)
	assert.ok(row, `the ${label} row is not on the page`)
	return row
}

/* ---------------------------------------------------------------- shape --- */

check('the script hands the client the exports object it reads', () => {
	const { completion } = makeWorld()
	assert.ok(completion, 'the script returned nothing')
	assert.deepEqual(Object.keys(completion), ['default'])
})

check('the plugin has the two pieces it needs and nothing else', () => {
	const { exported } = makeWorld()
	assert.deepEqual(Object.keys(exported).sort(), ['SettingsComponent', 'start'])
	assert.equal(typeof exported.SettingsComponent, 'function')
	assert.equal(typeof exported.start, 'function')
})

check('the manifest is the shape the client installs', () => {
	assert.equal(manifest.format, 1)
	assert.equal(manifest.id, 'com.z3em99.role-probe')
	assert.equal(manifest.name, 'Role Probe')
	assert.equal(manifest.author, 'Z3EM_EGY')
	assert.equal(manifest.version, '1.0.3')
	assert.equal(manifest.dist.script, 'index.js')
	// The jar is the native half, at the class its dex carries.
	assert.equal(manifest.dist.android.path, 'plugin.jar')
	assert.equal(manifest.dist.android.class, 'com.z3em99.roleprobe.RoleProbe')
})

/* ----------------------------------------------------------------- page --- */

check('the page is the probe row and Copy log, and nothing else', () => {
	const world = makeWorld()
	const words = texts(screen(world))
	assert.deepEqual(words, ['Role Probe', 'Role probe', 'Copy log'], `the page shows ${JSON.stringify(words)}`)
	const rows = hosts(screen(world)).filter(node => typeof node.props?.onPress === 'function')
	assert.equal(rows.length, 2, `the page has ${rows.length} pressable rows`)
})

check('the start line names the build', () => {
	const world = makeWorld()
	press(world, 'Copy log').props.onPress()
	const copied = world.clipboard[world.clipboard.length - 1] ?? ''
	assert.ok(copied.includes(`Role Probe ${manifest.version} started`), `the log says ${copied.split('\n')[0]}`)
})

/* ---------------------------------------------------------------- probe --- */

check('with no server the row says so in the log', () => {
	const world = makeWorld()
	press(world, 'Role probe').props.onPress()
	press(world, 'Copy log').props.onPress()
	const copied = world.clipboard[world.clipboard.length - 1] ?? ''
	assert.ok(copied.includes('role probe: no server found'), 'the row did not say there is no server')
})

check('the row writes the roles, his top role and the multi-colour ones', () => {
	const guilds = { g1: { id: 'g1', name: 'Test Server', roles: {} } }
	const roles = {
		r1: { id: 'r1', name: 'Plain', position: 1, color: 5793266, colorString: '#5865F2' },
		r2: {
			id: 'r2',
			name: 'Gradient',
			position: 5,
			color: 1118481,
			colorString: '#111111',
			colors: { primary_color: 1118481, secondary_color: 2236962, tertiary_color: null },
			colorStrings: { primaryColor: '#111111', secondaryColor: '#222222', tertiaryColor: null },
		},
	}
	const member = {
		roles: ['r1', 'r2'],
		color: 1118481,
		colorString: '#111111',
		colorStrings: { primaryColor: '#111111', secondaryColor: '#222222' },
	}
	const world = makeWorld({ guilds, storeRoles: roles, member, selected: 'g1' })
	press(world, 'Role probe').props.onPress()
	press(world, 'Copy log').props.onPress()
	const copied = world.clipboard[world.clipboard.length - 1] ?? ''
	assert.ok(copied.includes('role probe: server id=g1 name="Test Server"'), 'the server line is wrong')
	assert.ok(
		copied.includes('role probe: roles: guild 0, store 2, his own 2, total 2'),
		'the sources line is wrong',
	)
	assert.ok(copied.includes('role probe: his role ids: r1, r2'), 'his role ids are not written')
	assert.ok(copied.includes('role 1 id=r1 name="Plain" color=5793266'), 'the first role is not written')
	assert.ok(copied.includes('colors=absent'), 'a missing key is not written as absent')
	assert.ok(copied.includes('role 2 id=r2 name="Gradient"'), 'the second role is not written')
	assert.ok(copied.includes('"secondary_color":2236962'), 'the role colours are not written')
	assert.ok(copied.includes('his top role id=r2 name="Gradient"'), 'his top role is not the highest one')
	assert.ok(
		copied.includes('roles with more than one colour: Gradient (r2)'),
		'the multi-colour list is wrong',
	)
})

check('the jar status is read at start and again half a minute later', () => {
	const world = makeWorld()
	press(world, 'Copy log').props.onPress()
	const copied = world.clipboard[world.clipboard.length - 1] ?? ''
	assert.ok(copied.includes('jar status at start: native ok'), 'the start status is not written')
	assert.ok(copied.includes('jar status after 30s: native ok'), 'the later status is not written')
	assert.equal(copied.split('jar status').length - 1, 2, 'the status is not written exactly twice')
})

check('a row the chat list draws is what the jar is given', () => {
	const world = makeWorld({ selected: 'g1' })
	const row = {
		type: 1,
		message: {
			id: 'm1',
			authorId: 'u1',
			guildId: 'g1',
			roleColors: { primaryColor: '#aabbcc', secondaryColor: '#ddeeff' },
		},
	}
	const out = world.rowManager.prototype.generate([row])
	assert.equal(out, row, 'the row was not handed back as it was given')
	const push = world.native.find(call => call.name === 'com.z3em99.role-probe.setStops')
	assert.ok(push, 'setStops was not called')
	assert.deepEqual(JSON.parse(push.args[0]), {
		m1: { author: 'u1', stops: ['#aabbcc', '#ddeeff'] },
	})
})

check('stopping the plugin takes the map back', () => {
	const world = makeWorld()
	for (const fn of world.cleanups) fn()
	assert.ok(
		world.native.some(call => call.name === 'com.z3em99.role-probe.clearStops'),
		'clearStops was not called on cleanup',
	)
})

console.log(`\n${checks} checks passed`)
