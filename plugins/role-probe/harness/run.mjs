/*
 * The probe, run here without a phone.
 *
 * It drives the same modules the bundle is built from, against a fake client, so what
 * passes here is the code the phone runs. What it cannot prove is what the real client
 * keeps on a role: that is the whole point of the probe, and only the phone can say.
 *
 *   node harness/run.mjs
 */

import assert from 'node:assert/strict'
import { logText, log } from '../js/log.ts'
import {
	probeAuthors,
	probeColours,
	probeFields,
	probeGuildId,
	probeRoles,
	probeValue,
	roleProbe,
} from '../js/probe.ts'
import { CLEAR_STOPS, SET_STOPS, logJarStatus } from '../js/native.ts'
import {
	clearStops,
	colourStops,
	pushStops,
	setAuthorStops,
	stopsCount,
} from '../js/stops.ts'

/** Every native call the fake jar saw, reset with each client. */
let nativeCalls = []

let checks = 0
function check(name, fn) {
	fn()
	checks++
	console.log(`ok  ${name}`)
}

/** A client with the stores this plugin reads, as this client has them. */
function makeClient({
	selected = null,
	state = null,
	guilds = null,
	guildRoles = null,
	storeRoles = null,
	member = null,
} = {}) {
	const Stores = {
		SelectedGuildStore: {
			getGuildId: () => selected,
			getState: () => (state ? { guildId: state } : {}),
		},
		GuildStore: {
			getGuilds: () => guilds ?? {},
			getGuild: id =>
				guilds ? (guilds[id] ?? null) : { id: id ?? 'g1', name: 'S', roles: guildRoles ?? {} },
		},
		GuildRoleStore: { getRoles: () => storeRoles ?? {} },
		UserStore: { getCurrentUser: () => ({ id: 'me' }) },
		GuildMemberStore: { getMember: () => member },
	}
	nativeCalls = []
	globalThis.valenced = {
		discord: { flux: { Stores } },
		modules: {
			native: {
				callNativeMethodSync: (name, args) => {
					nativeCalls.push({ name, args })
					return 'native ok'
				},
			},
		},
	}
	return Stores
}

/* -------------------------------------------------------------- values --- */

check('a key that is not there is written as absent', () => {
	assert.equal(probeValue({ color: 1 }, 'colors'), 'absent')
	assert.equal(probeValue(null, 'color'), 'absent')
	assert.equal(probeValue(undefined, 'color'), 'absent')
})

check('a value is written as it is, nulls included', () => {
	assert.equal(probeValue({ color: 5793266 }, 'color'), '5793266')
	assert.equal(probeValue({ colorString: '#5865F2' }, 'colorString'), '#5865F2')
	assert.equal(probeValue({ colors: null }, 'colors'), 'null')
	assert.equal(probeValue({ colors: undefined }, 'colors'), 'undefined')
})

check('an object of colours is written whole', () => {
	const colors = { primary_color: 1118481, secondary_color: 2236962, tertiary_color: null }
	assert.equal(probeValue({ colors }, 'colors'), JSON.stringify(colors))
})

check('a long object is cut so one role cannot fill the log', () => {
	const wide = { a: 'x'.repeat(400) }
	const text = probeValue({ wide }, 'wide')
	assert.ok(text.length <= 183, `the value is ${text.length} characters`)
	assert.ok(text.endsWith('...'), 'the cut is not marked')
})

check('every key is asked about, in one line, absent or not', () => {
	const line = probeFields({ color: 1 })
	assert.equal(
		line,
		'color=1 colors=absent colorString=absent colorStrings=absent primaryColor=absent secondaryColor=absent tertiaryColor=absent',
	)
})

/* ------------------------------------------------------------ the roles --- */

check('one colour is one colour, three are three', () => {
	// The legacy single colour is not part of a gradient, so it is not counted.
	assert.deepEqual(probeColours({ color: 1, colorString: '#000001' }), [])
	assert.deepEqual(
		probeColours({ colors: { primary_color: 1, secondary_color: 2, tertiary_color: 3 } }),
		['1', '2', '3'],
	)
	// A null second colour is not a gradient.
	assert.deepEqual(probeColours({ colors: { primary_color: 1, secondary_color: null } }), ['1'])
	// The same colour in two places is still one colour.
	assert.deepEqual(
		probeColours({ colorString: '#111111', colors: { primary_color: '#111111' } }),
		['#111111'],
	)
})

check('the server is the selected one, or the first the client has', () => {
	makeClient({ selected: 'g9' })
	assert.equal(probeGuildId(), 'g9')
	makeClient({ state: 'g8' })
	assert.equal(probeGuildId(), 'g8')
	makeClient({ guilds: { g7: { id: 'g7' } } })
	assert.equal(probeGuildId(), 'g7')
	makeClient()
	assert.equal(probeGuildId(), '')
})

check('the roles come off the guild, then the store, then his own member', () => {
	// The guild's own record first: the role store answered nothing on his phone.
	makeClient({ guildRoles: { r1: { id: 'r1' } } })
	assert.deepEqual(probeRoles('g1', { guildRoles: { r1: { id: 'r1' } } }, null).map(r => r.id), ['r1'])
	// Then the role store, when the guild carries none.
	makeClient({ storeRoles: { r2: { id: 'r2' } } })
	assert.deepEqual(probeRoles('g1', { roles: {} }, null).map(r => r.id), ['r2'])
	// Then the roles on his own member, looked up one by one.
	makeClient({ guildRoles: { r3: { id: 'r3', name: 'His' } } })
	assert.deepEqual(
		probeRoles('g1', { guildRoles: { r3: { id: 'r3', name: 'His' } } }, { roles: ['r3'] }).map(r => r.id),
		['r3'],
	)
	// Nothing anywhere is an empty list, not a throw.
	makeClient()
	assert.deepEqual(probeRoles('g1', null, null), [])
})

/* ----------------------------------------------------------- the probe --- */

check('with no server the probe says so and stops', () => {
	makeClient()
	roleProbe()
	const text = logText()
	assert.ok(text.includes('role probe: no server found'), 'the probe did not say there is no server')
	assert.equal(text.includes('role probe: 0 roles'), false, 'the probe went on without a server')
})

check('the probe writes every role, his top role and the multi-colour ones', () => {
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
	makeClient({ guilds, storeRoles: roles, member, selected: 'g1' })
	roleProbe()
	const text = logText()
	assert.ok(text.includes('role probe: server id=g1 name="Test Server"'), 'the server line is wrong')
	assert.ok(
		text.includes('role probe: roles: guild 0, store 2, his own 2, total 2'),
		'the sources line is wrong',
	)
	assert.ok(text.includes('role probe: his role ids: r1, r2'), 'his role ids are not written')
	assert.ok(text.includes('role 1 id=r1 name="Plain" color=5793266'), 'the first role is not written')
	assert.ok(text.includes('colors=absent'), 'a missing key is not written as absent')
	assert.ok(text.includes('role 2 id=r2 name="Gradient"'), 'the second role is not written')
	assert.ok(text.includes('"secondary_color":2236962'), 'the role colours are not written')
	assert.ok(text.includes('his top role id=r2 name="Gradient"'), 'his top role is not the highest one')
	assert.ok(
		text.includes('roles with more than one colour: Gradient (r2)'),
		'the multi-colour list is wrong',
	)
	assert.ok(text.includes('role probe: done in'), 'the probe did not say it finished')
})

check('a member that is not loaded is said plainly', () => {
	makeClient({
		guilds: { g1: { id: 'g1', name: 'S', guildRoles: { r1: { id: 'r1', name: 'R' } } } },
		selected: 'g1',
	})
	roleProbe()
	assert.ok(
		logText().includes('his member record is not loaded in g1'),
		'the missing member is not reported',
	)
})

check('the stops are the colours in order, with repeats and non-colours out', () => {
	assert.deepEqual(
		colourStops({ primaryColor: '#AA0000', secondaryColor: '#00aa00', tertiaryColor: '#0000aa' }),
		['#aa0000', '#00aa00', '#0000aa'],
	)
	// The snake_case spelling reads the same.
	assert.deepEqual(colourStops({ primary_color: '#111111', secondary_color: '#111111' }), ['#111111'])
	// A null and a value that is not a colour are left out.
	assert.deepEqual(colourStops({ primaryColor: 'red', secondaryColor: null }), [])
	assert.deepEqual(colourStops(null), [])
})

check('the probe pushes the map, with a one-colour author left out', () => {
	const guilds = {
		g1: {
			id: 'g1',
			name: 'S',
			roles: {
				r1: { id: 'r1', position: 1, colorStrings: { primaryColor: '#111111', secondaryColor: '#222222' } },
				r2: { id: 'r2', position: 2, colorStrings: { primaryColor: '#333333', secondaryColor: null } },
			},
		},
	}
	const member = { roles: ['r1'], colorStrings: { primaryColor: '#111111', secondaryColor: '#222222' } }
	makeClient({ guilds, member, selected: 'g1' })
	clearStops()
	nativeCalls = []
	roleProbe()
	const push = nativeCalls.find(call => call.name === SET_STOPS)
	assert.ok(push, 'setStops was not called')
	assert.deepEqual(JSON.parse(push.args[0]), { me: ['#111111', '#222222'] })
	assert.ok(logText().includes('setStops: 1 author, 2 colours'), 'the push is not in the log')
})

check('a member the guild carries is in the map too', () => {
	const guild = {
		id: 'g1',
		name: 'S',
		roles: { r1: { id: 'r1', position: 1, colorStrings: { primaryColor: '#aa0000', secondaryColor: '#bbbbbb' } } },
		members: { u2: { userId: 'u2', roles: ['r1'] } },
	}
	makeClient({ guilds: { g1: guild }, member: { roles: ['r1'], colorStrings: { primaryColor: '#aa0000', secondaryColor: '#bbbbbb' } }, selected: 'g1' })
	clearStops()
	nativeCalls = []
	roleProbe()
	const push = nativeCalls.find(call => call.name === SET_STOPS)
	assert.ok(push, 'setStops was not called')
	assert.deepEqual(Object.keys(JSON.parse(push.args[0])).sort(), ['me', 'u2'])
	assert.ok(logText().includes('role probe: stops for 2 authors'), 'the author count is wrong')
})

check('the jar status is read, and a call that fails is written as a failure', () => {
	makeClient()
	logJarStatus('at start')
	assert.ok(logText().includes('jar status at start: native ok'), 'the status line is not written')
	globalThis.valenced.modules.native.callNativeMethodSync = () => {
		throw new Error('no such method')
	}
	logJarStatus('after 30s')
	assert.ok(
		logText().includes('jar status after 30s: the call failed: no such method'),
		'a failed status call is not written as one',
	)
})

check('stopping takes the map back', () => {
	makeClient()
	setAuthorStops('me', ['#111111', '#222222'])
	pushStops()
	clearStops()
	assert.ok(
		nativeCalls.some(call => call.name === CLEAR_STOPS),
		'clear was not called',
	)
	assert.equal(stopsCount(), 0, 'the map is not empty after a clear')
})

check('the log keeps the newest two hundred lines', () => {
	for (let i = 0; i < 260; i += 1) log(`line ${i}`)
	const lines = logText().split('\n')
	assert.equal(lines.length, 200)
	assert.ok(lines[lines.length - 1].endsWith('line 259'), 'the newest line is not the last one')
})

console.log(`\n${checks} checks passed`)
