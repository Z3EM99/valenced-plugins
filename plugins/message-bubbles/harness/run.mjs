/*
 * The harness: every decision the plugin makes, run here without a phone.
 *
 * It drives the same modules the bundle is built from, so what passes here is the
 * code the phone runs. What it cannot prove is that Discord paints the bubble
 * where the wrapper puts it - that needs the device.
 *
 *   node harness/run.mjs
 */

import assert from 'node:assert/strict'
import {
	borderColourFor,
	bubbleColour,
	bubbleStyle,
	decide,
	hexToRgb,
	inScope,
	isBlocked,
	normaliseHex,
	radiusPx,
	withTransparency,
} from '../js/bubble.ts'
import { bind, DEFAULTS, settings, update } from '../js/store.ts'
import { nativeStyle, paddingYDp } from '../js/style.ts'
import {
	PRESETS,
	gradientStops,
	isGradient,
	mixStops,
	presetById,
} from '../js/presets.ts'

let checks = 0
function check(name, fn) {
	fn()
	checks++
	console.log(`ok  ${name}`)
}

/* ------------------------------------------------------------- colours --- */

check('normaliseHex accepts the shapes a picker gives', () => {
	assert.equal(normaliseHex('#7c5cff'), '#7C5CFF')
	assert.equal(normaliseHex('7C5CFF'), '#7C5CFF')
	assert.equal(normaliseHex(' #2b7fff '), '#2B7FFF')
})

check('normaliseHex refuses what is not a colour', () => {
	for (const bad of ['red', '', '#fff', '#12345', null, undefined, 42, {}]) {
		assert.equal(normaliseHex(bad), null)
	}
})

check('hexToRgb splits the channels', () => {
	assert.deepEqual(hexToRgb('#7C5CFF'), { r: 124, g: 92, b: 255 })
	assert.equal(hexToRgb('nope'), null)
})

check('withTransparency turns a transparency into an alpha', () => {
	assert.equal(withTransparency('#7C5CFF', 20), 'rgba(124,92,255,0.8)')
	assert.equal(withTransparency('#7C5CFF', 0), 'rgba(124,92,255,1)')
	assert.equal(withTransparency('#7C5CFF', 100), 'rgba(124,92,255,0)')
	assert.equal(withTransparency('#2B7FFF', 45), 'rgba(43,127,255,0.55)')
})

check('withTransparency clamps rather than painting nothing', () => {
	assert.equal(withTransparency('#000000', 150), 'rgba(0,0,0,0)')
	assert.equal(withTransparency('#000000', -5), 'rgba(0,0,0,1)')
	assert.equal(withTransparency('not a colour', 20), 'transparent')
})

check('radiusPx holds the corner inside what a message can show', () => {
	assert.equal(radiusPx(16), 16)
	assert.equal(radiusPx(-4), 0)
	assert.equal(radiusPx(99), 34)
	assert.equal(radiusPx(12.6), 13)
	assert.equal(radiusPx(Number.NaN), 16)
})

/* --------------------------------------------------------------- scope --- */

const base = { ...DEFAULTS }

check('Both is every chat', () => {
	assert.equal(inScope({ ...base, chats: 'both' }, true), true)
	assert.equal(inScope({ ...base, chats: 'both' }, false), true)
})

check('DMs only leaves server messages alone', () => {
	assert.equal(inScope({ ...base, chats: 'dms' }, true), true)
	assert.equal(inScope({ ...base, chats: 'dms' }, false), false)
})

check('Servers only leaves DMs alone', () => {
	assert.equal(inScope({ ...base, chats: 'servers' }, true), false)
	assert.equal(inScope({ ...base, chats: 'servers' }, false), true)
})

check('a blacklisted server and a blacklisted DM are both left alone', () => {
	const current = { ...base, blockedServers: ['g1'], blockedDms: ['c1'] }
	assert.equal(isBlocked(current, { guildId: 'g1', channelId: 'c9' }), true)
	assert.equal(isBlocked(current, { channelId: 'c1' }), true)
	assert.equal(isBlocked(current, { guildId: 'g2', channelId: 'c2' }), false)
	assert.equal(isBlocked(current, { channelId: 'c2' }), false)
})

/* -------------------------------------------------------------- colour --- */

check('Custom mode: mine and everyone else, separately', () => {
	const current = { ...base, mode: 'custom', mine: '#7C5CFF', others: '#2B7FFF' }
	assert.equal(bubbleColour(current, {}, true), '#7C5CFF')
	assert.equal(bubbleColour(current, {}, false), '#2B7FFF')
	assert.equal(
		bubbleColour(current, { roleColour: '#23A55A' }, false),
		'#2B7FFF',
		'a role colour is not used in Custom mode',
	)
})

check('Role mode: everyone else takes their top role colour', () => {
	const current = { ...base, mode: 'role', mine: '#7C5CFF', others: '#2B7FFF' }
	assert.equal(bubbleColour(current, { roleColour: '#23A55A' }, false), '#23A55A')
	assert.equal(
		bubbleColour(current, { roleColour: null }, false),
		'#2B7FFF',
		'no role falls back to the everyone-else colour',
	)
	assert.equal(
		bubbleColour(current, {}, false),
		'#2B7FFF',
		'a DM has no roles, so it falls back too',
	)
	assert.equal(
		bubbleColour(current, { roleColour: '#23A55A' }, true),
		'#23A55A',
		'the user\u2019s own bubbles take their own top role colour too',
	)
	assert.equal(
		bubbleColour(current, { roleColour: null }, true),
		'#7C5CFF',
		'with no coloured role the user falls back to My bubbles',
	)
})

check('a broken colour in storage cannot paint an invisible bubble', () => {
	const current = { ...base, mine: 'red', others: '' }
	assert.equal(bubbleColour(current, {}, true), '#7C5CFF')
	assert.equal(bubbleColour(current, {}, false), '#2B7FFF')
})

/* ------------------------------------------------------------- decision --- */

check('decide: a DM in scope gets a bubble', () => {
	const current = { ...base, chats: 'dms' }
	const decision = decide(current, { id: 'm1', authorId: 'u2', channelId: 'c1' }, {}, false)
	assert.equal(decision.show, true)
	assert.equal(decision.reason, 'bubble')
	assert.equal(decision.colour, '#2B7FFF')
})

check('decide: a server message under DMs only is left alone', () => {
	const current = { ...base, chats: 'dms' }
	const decision = decide(
		current,
		{ id: 'm1', authorId: 'u2', channelId: 'c1', guildId: 'g1' },
		{},
		false,
	)
	assert.equal(decision.show, false)
	assert.equal(decision.reason, 'server-out-of-scope')
})

check('decide: a blacklisted chat is left alone even in scope', () => {
	const current = { ...base, blockedDms: ['c1'] }
	const decision = decide(current, { id: 'm1', authorId: 'u2', channelId: 'c1' }, {}, false)
	assert.equal(decision.show, false)
	assert.equal(decision.reason, 'blacklisted')
})

check('decide: Role mode reads the role colour on a server message', () => {
	const current = { ...base, mode: 'role' }
	const decision = decide(
		current,
		{ id: 'm1', authorId: 'u2', channelId: 'c1', guildId: 'g1' },
		{ roleColour: '#EB459E' },
		false,
	)
	assert.equal(decision.show, true)
	assert.equal(decision.colour, '#EB459E')
})

/* ---------------------------------------------------------------- style --- */

check('bubbleStyle carries the fill and the border at their own transparency', () => {
	const style = bubbleStyle({ ...base, fill: 20, border: 45 }, '#7C5CFF')
	assert.equal(style.backgroundColor, 'rgba(124,92,255,0.8)')
	assert.equal(style.borderColor, 'rgba(124,92,255,0.55)')
	assert.equal(style.borderWidth, 1)
	assert.equal(style.borderRadius, 16)
})

check('the border follows the bubble colour by default', () => {
	assert.equal(borderColourFor({ ...base }, '#7C5CFF'), '#7C5CFF')
})

check('a border colour of its own is used when Custom is chosen', () => {
	const current = { ...base, borderMode: 'custom', borderColour: '#23A55A' }
	assert.equal(borderColourFor(current, '#7C5CFF'), '#23A55A')
})

check('a broken border colour falls back to the bubble colour', () => {
	const current = { ...base, borderMode: 'custom', borderColour: 'nope' }
	assert.equal(borderColourFor(current, '#7C5CFF'), '#7C5CFF')
})

check('no border means no colour to paint', () => {
	assert.equal(borderColourFor({ ...base, borderOn: false }, '#7C5CFF'), 'transparent')
})

check('a custom border colour reaches the style at the border transparency', () => {
	const current = { ...base, borderMode: 'custom', borderColour: '#23A55A', border: 45 }
	const style = bubbleStyle(current, '#7C5CFF')
	assert.equal(style.borderColor, 'rgba(35,165,90,0.55)')
	assert.equal(style.backgroundColor, 'rgba(124,92,255,0.8)')
})

check('turning the border off leaves no line at all', () => {
	const style = bubbleStyle({ ...base, borderOn: false }, '#7C5CFF')
	assert.equal(style.borderWidth, 0)
	assert.equal(style.borderColor, 'transparent')
})

check('Fit to text hugs, Full width stretches', () => {
	const fit = bubbleStyle({ ...base, width: 'fit' }, '#7C5CFF')
	assert.equal(fit.alignSelf, 'flex-start')
	assert.equal(fit.maxWidth, undefined)
	const full = bubbleStyle({ ...base, width: 'full' }, '#7C5CFF')
	assert.equal(full.alignSelf, 'stretch')
	assert.equal(full.maxWidth, '100%')
})

check('the bubble never sets a text colour', () => {
	const style = bubbleStyle({ ...base }, '#7C5CFF')
	for (const key of Object.keys(style)) {
		assert.ok(
			!/color$/i.test(key) || key === 'backgroundColor' || key === 'borderColor',
			`${key} is a text colour and must not be here`,
		)
	}
})

/* ---------------------------------------------------------------- store --- */

/* ------------------------------------------------------------ the jar --- */

const styled = over => ({ ...DEFAULTS, ...over })

check('the style is the JSON the jar parses', () => {
	const style = JSON.parse(nativeStyle(styled({})))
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
	assert.equal(style.mineColor, '#7C5CFF', 'his own bubble')
	assert.equal(style.radius, 16)
	assert.equal(style.strokeWidth, 0)
	assert.equal(style.padding, 8, 'the jar hugs the text, so it needs room inside')
})

check('a border brings its own colour, and no border is transparent', () => {
	const off = JSON.parse(nativeStyle(styled({ borderWidth: 0, borderColour: '#FFFFFF' })))
	assert.equal(off.strokeWidth, 0)
	assert.equal(off.strokeColor, '#00000000')

	const on = JSON.parse(nativeStyle(styled({ borderWidth: 3, borderColour: '#FFFFFF' })))
	assert.equal(on.strokeWidth, 3)
	assert.equal(on.strokeColor, '#FFFFFF')
})

check('the vertical padding is the jar rule, in the style and in the preview', () => {
	// The jar keeps 5 dp vertical unless it is told paddingY, so the plugin tells it every
	// time, and the preview draws with the same number: the pill cannot drift from the
	// preview when he moves the Padding slider.
	for (const [padding, horizontal, vertical] of [
		[8, 8, 5],
		[16, 16, 10],
		[4, 4, 2],
		[0, 8, 5],
		[400, 24, 14],
	]) {
		const style = JSON.parse(nativeStyle(styled({ padding })))
		assert.equal(style.padding, horizontal, `padding ${padding} sent ${style.padding}`)
		assert.equal(style.paddingY, vertical, `padding ${padding} sent paddingY ${style.paddingY}`)
		assert.equal(paddingYDp(padding), style.paddingY, 'the preview and the style disagree')
	}
})

check('the thirteen styles are the ones he asked for, named as TikTok names them', () => {
	const names = PRESETS.map(preset => preset.name)
	assert.deepEqual(names, [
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
	])
	assert.equal(new Set(PRESETS.map(preset => preset.id)).size, PRESETS.length, 'two ids are the same')
	for (const preset of PRESETS) {
		assert.ok(preset.stops.length >= 1, `${preset.name} has no colour`)
		for (const stop of preset.stops) {
			assert.match(stop, /^#[0-9A-F]{6}$/, `${preset.name} has a stop that is not a colour`)
		}
	}
	assert.deepEqual(PRESETS.filter(preset => isGradient(preset)).map(preset => preset.name), [
		'Cyberpunk',
		'Aurora',
		'Tide',
	])
})

check('a style sends its colours and its stops, and a solid one sends no stops', () => {
	const aurora = JSON.parse(nativeStyle(styled({ preset: 'aurora' })))
	assert.equal(aurora.mineColor, '#3B82F6', 'the first stop is not the colour')
	assert.equal(aurora.color, '#3B82F6', 'the other people colour is not the first stop')
	assert.deepEqual(aurora.mineGradient, ['#3B82F6', '#8B5CF6'])
	assert.deepEqual(aurora.othersGradient, ['#3B82F6', '#8B5CF6'])

	const mango = JSON.parse(nativeStyle(styled({ preset: 'mango' })))
	assert.equal(mango.mineColor, '#F59E0B')
	assert.deepEqual(mango.mineGradient, [], 'a solid style sent gradient stops')

	// No style picked, and a stored id that is not one of ours: the colours he set stand.
	for (const preset of ['', 'gone']) {
		const style = JSON.parse(nativeStyle(styled({ preset, mine: '#123456', others: '#654321' })))
		assert.equal(style.mineColor, '#123456', `preset "${preset}" overrode his own colour`)
		assert.deepEqual(style.mineGradient, [])
	}
})

check('a gradient mixes between its stops and lands on both ends', () => {
	const stops = ['#000000', '#FFFFFF']
	assert.equal(mixStops(stops, 0), '#000000')
	assert.equal(mixStops(stops, 1), '#FFFFFF')
	assert.equal(mixStops(stops, 0.5), '#808080')
	assert.equal(mixStops(['#3B82F6'], 0.7), '#3B82F6')
	assert.equal(mixStops(['#14B8A6', '#3B82F6'], -1), '#14B8A6')
	assert.equal(mixStops(['#14B8A6', '#3B82F6'], 4), '#3B82F6')
})

check('the two transparency sliders reach the jar as percentages', () => {
	// They only ever changed the preview before this, which is a slider that does
	// nothing on the phone. 0 is solid, 100 is invisible, and anything wild is held
	// inside that range.
	assert.equal(JSON.parse(nativeStyle(styled({ fill: 20, border: 45 }))).fill, 20)
	assert.equal(JSON.parse(nativeStyle(styled({ fill: 20, border: 45 }))).border, 45)

	const wild = JSON.parse(nativeStyle(styled({ fill: -20, border: 900 })))
	assert.equal(wild.fill, 0)
	assert.equal(wild.border, 100)

	const odd = JSON.parse(nativeStyle(styled({ fill: '20', border: null })))
	assert.equal(odd.fill, 20)
	assert.equal(odd.border, 0)
})

check('the jar is never sent a value it cannot read', () => {
	// The jar takes dp numbers and a hex colour. Anything else is clamped or
	// replaced here rather than on the phone.
	const wild = JSON.parse(
		nativeStyle(
			styled({
				radius: 900,
				borderWidth: -4,
				others: 'not a colour',
				mine: '#GGGGGG',
				borderColour: '#GGGGGG',
			}),
		),
	)
	assert.equal(wild.radius, 34, 'radius is clamped to the slider range')
	assert.equal(wild.strokeWidth, 0, 'a negative border is no border')
	assert.equal(wild.color, '#2B7FFF', 'an unreadable colour falls back to the approved one')
	assert.equal(wild.mineColor, '#7C5CFF', 'and so does his own')
	assert.equal(wild.strokeColor, '#00000000')
	assert.equal(wild.padding, 8, 'a padding of nothing falls back to the jar default')
})

check('a padding he sets is what is sent', () => {
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 12 }))).padding, 12)
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 0 }))).padding, 8)
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 400 }))).padding, 24)
})

check('the avatar switch is a boolean in the payload', () => {
	assert.equal(JSON.parse(nativeStyle(DEFAULTS)).avatarInside, false)
	assert.equal(JSON.parse(nativeStyle(styled({ avatarInside: true }))).avatarInside, true)
	assert.equal(JSON.parse(nativeStyle(styled({ avatarInside: 'yes' }))).avatarInside, false)
})

check('the signed-in id is carried, or an empty string', () => {
	// The jar sees the message's author but not who is signed in, so "my messages"
	// is a comparison only JS can supply. Nothing to supply means an empty string,
	// never a guess and never a missing key.
	assert.equal(JSON.parse(nativeStyle(DEFAULTS)).meId, '')
	assert.equal(
		JSON.parse(nativeStyle(DEFAULTS, '123456789012345678')).meId,
		'123456789012345678',
	)
	assert.equal(JSON.parse(nativeStyle(DEFAULTS, 42)).meId, '')
	assert.equal(JSON.parse(nativeStyle(DEFAULTS, null)).meId, '')
})

check('the switches are sent as booleans, never as words', () => {
	const off = JSON.parse(nativeStyle(styled({})))
	assert.equal(off.textCustomColor, false)

	const on = JSON.parse(nativeStyle(styled({ textCustomColor: true })))
	assert.equal(on.textCustomColor, true)

	// Storage that has been hand-edited, or written by an older build, still sends a
	// boolean: the jar decides by true, and "yes" is not true.
	const odd = JSON.parse(nativeStyle(styled({ textCustomColor: 'true' })))
	assert.equal(odd.textCustomColor, false)

	assert.equal(
		JSON.parse(nativeStyle(styled({ textColor: 'not a colour' }))).textColor,
		'#DBDEE1',
	)
})

check('the bubble role colour is never asked for, whatever storage says', () => {
	// A bubble that takes a role colour is not something this client offers, so the
	// key is sent false and there is no control for it. A cache written by an older
	// build that says true must not bring it back.
	assert.equal(JSON.parse(nativeStyle(styled({ roleColor: true }))).roleColor, false)
})

check('the role text switch is carried to the jar as a boolean', () => {
	// The colour itself is drawn by the row hook in JS; the jar is told the switch so
	// both halves agree on what is on.
	assert.equal(JSON.parse(nativeStyle(DEFAULTS)).textRoleColor, false)
	assert.equal(
		JSON.parse(nativeStyle(styled({ textRoleColor: true }))).textRoleColor,
		true,
	)
})

check('a bubble that is off still describes itself as off', () => {
	const style = JSON.parse(nativeStyle(styled({ bubbleOn: false })))
	assert.equal(style.enabled, false)
})

check('the defaults are what the approved design shows', () => {
	assert.deepEqual(DEFAULTS, {
		bubbleOn: true,
		preset: '',
		borderWidth: 0,
		padding: 8,
		textRoleColor: false,
		textCustomColor: false,
		textColor: '#DBDEE1',
		mode: 'custom',
		mine: '#7C5CFF',
		others: '#2B7FFF',
		radius: 16,
		fill: 20,
		border: 45,
		borderOn: true,
		avatarInside: false,
		borderMode: 'role',
		borderColour: '#FFFFFF',
		width: 'fit',
		avatar: 'outside',
		chats: 'both',
		blockedDms: [],
		blockedServers: [],
	})
})

check('update writes through to storage and settings reads it back', () => {
	const storage = { cache: { ...DEFAULTS } }
	bind(storage)
	update({ radius: 24, mode: 'role' })
	assert.equal(storage.cache.radius, 24)
	assert.equal(storage.cache.mode, 'role')
	assert.equal(settings().radius, 24)
	assert.equal(settings().fill, 20, 'untouched fields stay')
	bind(null)
})

check('a half-written storage still answers with every field', () => {
	const storage = { cache: { mode: 'role' } }
	bind(storage)
	const current = settings()
	assert.equal(current.mode, 'role')
	assert.equal(current.radius, 16)
	assert.deepEqual(current.blockedDms, [])
	assert.deepEqual(current.blockedServers, [])
	bind(null)
})

check('before start and after stop the defaults are what is in force', () => {
	bind(null)
	assert.deepEqual(settings(), DEFAULTS)
})

console.log(`\n${checks} checks passed`)
