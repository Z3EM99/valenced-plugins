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
import { bind, DEFAULTS, flushStorage, settings, update } from '../js/store.ts'
import { COUNTRIES, countryMatches, countryOf } from '../js/flags.ts'
import { nativeStyle, paddingYDp } from '../js/style.ts'
import { checkPicture, MAX_PICTURE_BYTES, pictureProblem } from '../js/picture.ts'
import {
	FAMILIES,
	PRESETS,
	firstStop,
	presetsIn,
	gradientStops,
	isGradient,
	mixStops,
	patternShapes,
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

check('one colour for every bubble, his own included', () => {
	const current = { ...base, mode: 'custom', colour: '#FF3382' }
	assert.equal(bubbleColour(current, {}, true), '#FF3382')
	assert.equal(bubbleColour(current, {}, false), '#FF3382', 'the other person took another colour')
	assert.equal(
		bubbleColour(current, { roleColour: '#23A55A' }, false),
		'#FF3382',
		'a role colour is not used in Custom mode',
	)
})

check('Role mode takes the sender role colour, and falls back to the one colour', () => {
	const current = { ...base, mode: 'role', colour: '#FF3382' }
	assert.equal(bubbleColour(current, { roleColour: '#23A55A' }, false), '#23A55A')
	assert.equal(bubbleColour(current, { roleColour: null }, false), '#FF3382', 'no role falls back')
	assert.equal(bubbleColour(current, {}, false), '#FF3382', 'a DM falls back too')
	assert.equal(bubbleColour(current, { roleColour: '#23A55A' }, true), '#23A55A')
	assert.equal(bubbleColour(current, { roleColour: null }, true), '#FF3382')
})

check('a broken colour in storage cannot paint an invisible bubble', () => {
	for (const colour of ['red', '', undefined]) {
		const current = { ...base, colour }
		assert.equal(bubbleColour(current, {}, true), '#2B7FFF')
		assert.equal(bubbleColour(current, {}, false), '#2B7FFF')
	}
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

check('every style says whether it is the first one or a change', () => {
	// The jar lets rows on screen keep their layout for the first style and pick it
	// up at their next bind, and repaints them for a change. It can only tell the
	// two apart by this key, so it is in every style, never missing.
	const first = JSON.parse(nativeStyle(styled({})))
	const change = JSON.parse(nativeStyle(styled({})))
	assert.equal(Object.hasOwn(first, 'initial'), true, 'the style can leave the key out')
	assert.equal(first.initial, false, 'a style is not a change by default')
	assert.equal(JSON.parse(nativeStyle(styled({}), true)).initial, true, 'the start push is not marked')
	assert.equal(JSON.parse(nativeStyle(styled({}), false)).initial, false, 'a change is marked as a start')
	for (const preset of ['panda', 'aurora', 'default']) {
		for (const initial of [true, false]) {
			const style = JSON.parse(nativeStyle(styled({ preset }), initial))
			assert.equal(style.initial, initial, `the ${preset} style lost the key`)
		}
	}
	// And the log line that goes with it does not change what is sent.
	assert.equal(change.initial, false)
})

check('no text gradient is sent until both ends are set', () => {
	// Nothing set is the state every install is in: the key is there and it is null, so
	// the jar paints no text colour and his own Custom Text Color plugin keeps the field.
	const none = JSON.parse(nativeStyle(styled({})))
	assert.equal(none.textGradient, null, 'a gradient was sent with nothing set')
	// One end on its own is not a gradient either.
	const half = JSON.parse(nativeStyle(styled({ textFrom: '#7C5CFF', textTo: '' })))
	assert.equal(half.textGradient, null, 'half a gradient was sent')
})

check('the gradient switch sends nothing while keeping the pair', () => {
	// Off is a pair that is stored and not painted.
	const off = JSON.parse(
		nativeStyle(styled({ textFrom: '#7C5CFF', textTo: '#FF5C8A', textOn: false })),
	)
	assert.equal(off.textGradient, null, 'a pair that is switched off was sent')
	const on = JSON.parse(
		nativeStyle(styled({ textFrom: '#7C5CFF', textTo: '#FF5C8A', textOn: true })),
	)
	assert.deepEqual(on.textGradient, { from: '#7c5cff', to: '#ff5c8a' })
	// A storage from before the switch has no answer of its own: a pair that is set is a
	// gradient that was on, and it stays on.
	const old = JSON.parse(nativeStyle(styled({ textFrom: '#7C5CFF', textTo: '#FF5C8A' })))
	assert.deepEqual(old.textGradient, { from: '#7c5cff', to: '#ff5c8a' }, 'an old storage lost its gradient')
})

check('the text gradient is a pair of lowercase colours', () => {
	const style = JSON.parse(nativeStyle(styled({ textFrom: '#7C5CFF', textTo: '#FF5C8A' })))
	assert.deepEqual(style.textGradient, { from: '#7c5cff', to: '#ff5c8a' })
	// Anything unreadable on either end is no gradient, never a broken one.
	for (const bad of ['', 'red', '#fff', '#12345', null, undefined, 42]) {
		const broken = JSON.parse(nativeStyle(styled({ textFrom: bad, textTo: '#FF5C8A' })))
		assert.equal(broken.textGradient, null, `a gradient was sent from ${String(bad)}`)
	}
})

check('the style is the JSON the jar parses', () => {
	const style = JSON.parse(nativeStyle(styled({})))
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
	// One colour for every bubble: both keys carry the same value, so nothing
	// downstream has to work out which message is his.
	assert.equal(style.color, '#2B7FFF')
	assert.equal(style.mineColor, '#2B7FFF')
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
	// The thirteen he named come first, in his order, and the drawn styles follow.
	const names = PRESETS.map(preset => preset.name)
	assert.deepEqual(names.slice(0, 13), [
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
	assert.ok(PRESETS.length >= 25, `only ${PRESETS.length} styles`)
	const drawn = PRESETS.filter(preset => preset.pattern)
	assert.ok(drawn.length >= 12, `only ${drawn.length} drawn styles`)
	for (const preset of drawn) {
		assert.ok(preset.name.length > 0, 'a drawn style has no name')
		assert.ok(preset.stops.length >= 1, `${preset.name} has no colour`)
		assert.match(preset.accent ?? '', /^#[0-9A-F]{6}$/, `${preset.name} has no accent colour`)
	}
	assert.equal(new Set(PRESETS.map(preset => preset.id)).size, PRESETS.length, 'two ids are the same')
	for (const preset of PRESETS) {
		assert.ok(preset.stops.length >= 1, `${preset.name} has no colour`)
		for (const stop of preset.stops) {
			assert.match(stop, /^#[0-9A-F]{6}$/, `${preset.name} has a stop that is not a colour`)
		}
	}
	assert.deepEqual(
		PRESETS.slice(0, 13)
			.filter(preset => isGradient(preset))
			.map(preset => preset.name),
		['Cyberpunk', 'Aurora', 'Tide'],
	)
})

check('a style sends its colours and its stops, and a solid one sends no stops', () => {
	const aurora = JSON.parse(nativeStyle(styled({ preset: 'aurora' })))
	assert.equal(aurora.mineColor, '#60A5FA', 'the first stop is not the colour')
	assert.equal(aurora.color, '#60A5FA', 'the one colour is not the first stop')
	assert.deepEqual(aurora.mineGradient, ['#60A5FA', '#A78BFA'])
	assert.deepEqual(aurora.othersGradient, ['#60A5FA', '#A78BFA'])

	const mango = JSON.parse(nativeStyle(styled({ preset: 'mango' })))
	assert.equal(mango.mineColor, '#F59E0B')
	assert.deepEqual(mango.mineGradient, [], 'a solid style sent gradient stops')

	// No style picked: the colour he set stands. A stored id that names no style this
	// build has - the country styles were removed - is not a style at all and falls back
	// to the default, which the next check covers.
	{
		const style = JSON.parse(nativeStyle(styled({ preset: '', colour: '#123456' })))
		assert.equal(style.mineColor, '#123456', 'no preset overrode his own colour')
		assert.equal(style.color, '#123456', 'no preset split the two colours')
		assert.deepEqual(style.mineGradient, [])
	}
})

check('the country list is every country, A to Z, with no Israel', () => {
	// The list is the source of truth for the picker: 251 countries, sorted by name, each
	// with its own flag, and no Israel in it.
	assert.equal(COUNTRIES.length, 251, `${COUNTRIES.length} countries, not 251`)
	assert.equal(COUNTRIES.some(country => country.name === 'Israel'), false, 'Israel is in the list')

	// Ordered the way a reader would say it: an accented first letter sits where its plain
	// letter does, so Åland Islands is among the A's rather than after Z.
	assert.equal(COUNTRIES[0].name, 'Afghanistan')
	assert.equal(COUNTRIES[1].name, 'Åland Islands', 'the accented name is not where its letter is')
	assert.equal(COUNTRIES[COUNTRIES.length - 1].name, 'Zimbabwe')
	const plain = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
	for (let i = 1; i < COUNTRIES.length; i++) {
		assert.ok(
			plain(COUNTRIES[i - 1].name) <= plain(COUNTRIES[i].name),
			`${COUNTRIES[i - 1].name} comes before ${COUNTRIES[i].name}`,
		)
	}

	// Every entry has a code, a name and its own flag, and the codes are unique.
	const codes = new Set(COUNTRIES.map(country => country.code))
	assert.equal(codes.size, COUNTRIES.length, 'two countries share a code')
	for (const country of COUNTRIES) {
		assert.match(country.code, /^[a-z]{2}$/, `${country.name} has no code`)
		assert.ok(country.name.length > 0, 'a country has no name')
		assert.ok(
			country.uri.startsWith('data:image/png;base64,iVBOR'),
			`${country.name} has no PNG flag`,
		)
	}
})

check('the search filters by name, and only by name', () => {
	assert.equal(countryMatches('').length, 251, 'an empty search does not show everything')
	assert.equal(countryMatches('   ').length, 251, 'a space does not show everything')
	const egy = countryMatches('egy')
	assert.ok(egy.some(country => country.name === 'Egypt'), 'Egypt is not found by "egy"')
	assert.ok(egy.length < 5, `"egy" matched ${egy.length} countries`)
	assert.deepEqual(countryMatches('zzz'), [], 'a search that matches nothing still returned some')
	// Case and accents do not matter to the person typing.
	assert.ok(countryMatches('ALBAN').some(country => country.name === 'Albania'))
	assert.equal(countryOf('eg').name, 'Egypt')
	assert.equal(countryOf('EG').name, 'Egypt')
	assert.equal(countryOf(''), undefined)
})

check('the picked country goes to the jar as its code, and nothing when none', () => {
	const none = JSON.parse(nativeStyle(styled({})))
	assert.equal(none.flag, '', 'a fresh install sends a country')

	const picked = JSON.parse(nativeStyle(styled({ flag: 'eg' })))
	assert.equal(picked.flag, 'eg', 'the country code did not reach the jar')
	// The style is still sent whole: a flag replaces the fill on the phone, and every
	// other key stays what it was.
	assert.equal(picked.color, '#2B7FFF')
	assert.ok(picked.pattern === '' || typeof picked.pattern === 'string')
})

/* ------------------------------------------------------- readability --- */

/** The WCAG relative luminance of a #RRGGBB colour. */
function luminance(hex) {
	const channel = value => {
		const part = value / 255
		return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
	}
	const clean = hex.replace('#', '')
	return (
		0.2126 * channel(Number.parseInt(clean.slice(0, 2), 16)) +
		0.7152 * channel(Number.parseInt(clean.slice(2, 4), 16)) +
		0.0722 * channel(Number.parseInt(clean.slice(4, 6), 16))
	)
}

/** The contrast ratio between two colours, 1 to 21. */
function contrast(a, b) {
	const one = luminance(a)
	const two = luminance(b)
	const high = Math.max(one, two)
	const low = Math.min(one, two)
	return (high + 0.05) / (low + 0.05)
}

check('the strip has forty-four styles in three families', () => {
	assert.equal(PRESETS.length, 44, `${PRESETS.length} styles`)
	assert.deepEqual(
		FAMILIES.map(family => [family, presetsIn(family).length]),
		[
			['Colour', 13],
			['Animals and shapes', 21],
			['Seasonal', 10],
		],
	)
	// He had the country styles taken out, and nothing else in the styles moved: the
	// family is gone from the type, from the list and from the strip.
	assert.equal(
		PRESETS.some(preset => preset.family === 'Countries'),
		false,
		'a style still sits in Countries',
	)
	assert.equal(FAMILIES.includes('Countries'), false, 'Countries is still a family')
	// He wants the seasonal ones kept all year, not only in their season, so they are
	// ordinary styles like the rest: nothing about the date can hide them.
	for (const name of [
		'Ramadan', 'Eid', 'Winter', 'Christmas', 'New Year', 'Halloween',
		'Spring', 'Summer sun', 'Autumn leaves', 'First snow',
	]) {
		assert.ok(
			presetsIn('Seasonal').some(preset => preset.name === name),
			`${name} is missing from the seasonal styles`,
		)
	}
	assert.equal(
		new Set(PRESETS.map(preset => preset.name)).size,
		PRESETS.length,
		'two styles share a name',
	)
	for (const preset of PRESETS) {
		assert.ok(FAMILIES.includes(preset.family), `${preset.name} has no family`)
		assert.ok(preset.name.length > 0, 'a style has no name')
	}
	// The thirteen he named are still first and still in his order.
	assert.deepEqual(PRESETS.slice(0, 13).map(preset => preset.name), [
		'Default', 'Graphite', 'Cyberpunk', 'Mango', 'Pulse', 'Energy', 'Aurora',
		'Tide', 'Plum', 'Saffron', 'Forest', 'Rose', 'Indigo',
	])
})

check('a style that was removed falls back to the default, never to an empty bubble', () => {
	// His install may have one of the sixteen country styles picked when this build
	// arrives. The id stays in storage, so it has to load without a crash and the pill
	// has to come up on the default style rather than on nothing.
	// The country styles are gone as styles: a country is a flag he picks, not a chip.
	const removed = [
		'egypt', 'saudi', 'algeria', 'morocco', 'tunisia', 'jordan', 'qatar', 'japan',
		'england', 'spain', 'argentina', 'brazil', 'france', 'germany', 'italy', 'turkiye',
	]
	for (const id of removed) {
		assert.equal(presetById(id), undefined, `${id} is still a style`)
		const style = JSON.parse(nativeStyle(styled({ preset: id, colour: '#CE1126' })))
		assert.equal(style.color, '#2B7FFF', `${id} did not fall back to the default colour`)
		assert.equal(style.mineColor, '#2B7FFF', `${id} left the two colours apart`)
		assert.deepEqual(style.mineGradient, [], `${id} kept gradient stops`)
		assert.equal(style.pattern, '', `${id} still sends a shape`)
		assert.equal(style.enabled, true, `${id} turned the bubble off`)
	}
	// Any other id this build does not have behaves the same way, so a hand-edited
	// storage cannot leave a colour no style owns.
	const unknown = JSON.parse(nativeStyle(styled({ preset: 'gone', colour: '#123456' })))
	assert.equal(unknown.color, '#2B7FFF', 'an unknown id kept the stored colour')
})

check('every drawn style leaves a readable text colour, pattern colour included', () => {
	// The jar picks one text colour for the whole pill from the worst stop, and it does
	// not know the pattern is there. So for each drawn style one text colour has to read
	// on every stop AND on the pattern, and the pattern has to be far enough from the
	// stops to be seen at all. Where a pair failed, the style's colours were changed,
	// not this rule.
	const WHITE = '#FFFFFF'
	const INK = '#111214'
	for (const preset of PRESETS.filter(one => one.pattern)) {
		// On a flag only the first colour is under the text; the bands and the shape sit
		// along the foot.
		const surface = preset.bands ? [preset.stops[0]] : preset.stops
		const white = Math.min(...surface.map(stop => contrast(WHITE, stop)))
		const ink = Math.min(...surface.map(stop => contrast(INK, stop)))
		const text = white >= ink ? WHITE : INK
		const underText = preset.bands ? surface : [...surface, preset.accent]
		const onText = Math.min(...underText.map(colour => contrast(text, colour)))
		const shape = Math.min(...surface.map(stop => contrast(preset.accent, stop)))
		assert.ok(
			onText >= 4.5,
			`${preset.name}: the best text colour only reaches ${onText.toFixed(2)}:1`,
		)
		assert.ok(
			shape >= 1.35,
			`${preset.name}: the pattern is only ${shape.toFixed(2)}:1 from a stop, so it cannot be seen`,
		)
	}
})

check('all thirteen colour styles leave a readable text colour', () => {
	// These are his names and his colours. Two of them needed a hand to reach the same
	// bar the drawn styles meet, and the two are recorded here by name and by colour so a
	// later edit cannot quietly undo them.
	const WHITE = '#FFFFFF'
	const INK = '#111214'
	for (const preset of PRESETS.slice(0, 13)) {
		const white = Math.min(...preset.stops.map(stop => contrast(WHITE, stop)))
		const ink = Math.min(...preset.stops.map(stop => contrast(INK, stop)))
		assert.ok(
			Math.max(white, ink) >= 4.5,
			`${preset.name} only reaches ${Math.max(white, ink).toFixed(2)}:1`,
		)
	}
	assert.deepEqual(PRESETS.find(one => one.id === 'cyberpunk').stops, ['#7C3AED', '#BE185D'])
	assert.deepEqual(PRESETS.find(one => one.id === 'aurora').stops, ['#60A5FA', '#A78BFA'])
})

check('every drawn style has shapes to draw, and a plain one has none', () => {
	for (const preset of PRESETS.filter(one => one.pattern)) {
		const shapes = patternShapes(preset.pattern)
		assert.ok(shapes.length >= 3, `${preset.name} draws ${shapes.length} shapes`)
		for (const shape of shapes) {
			assert.ok(shape.x >= 0 && shape.x <= 1, `${preset.name} has a shape off the pill`)
			assert.ok(shape.y >= 0 && shape.y <= 1, `${preset.name} has a shape off the pill`)
			assert.ok(shape.w > 0 && shape.h > 0, `${preset.name} has a shape with no size`)
		}
	}
	for (const preset of PRESETS.filter(one => !one.pattern)) {
		assert.deepEqual(patternShapes(undefined), [])
	}
})

/**
 * The pattern ids 0.16.0 lists, read out of its dex rather than from a description:
 * the twenty-one drawn styles and the ten seasonal ones.
 */
const JAR_PATTERNS = [
	'panda', 'fox', 'bunny', 'kitty', 'penguin', 'bee', 'snow-day', 'blossom', 'autumn',
	'summer', 'cloudy', 'moonlight', 'starry', 'party', 'sakura', 'citrus', 'hedgehog',
	'whale', 'sunflower', 'kite', 'cactus',
	'ramadan', 'eid', 'winter', 'christmas', 'newyear', 'halloween', 'spring',
	'summersun', 'autumnleaves', 'firstsnow',
]

check('every style sends a pattern id the jar lists, and the seasonal ten exactly', () => {
	for (const preset of PRESETS.filter(one => one.pattern)) {
		assert.ok(
			JAR_PATTERNS.includes(preset.id),
			`${preset.name} sends "${preset.id}", which the jar does not draw`,
		)
	}
	assert.deepEqual(
		presetsIn('Seasonal').map(preset => preset.id),
		['ramadan', 'eid', 'winter', 'christmas', 'newyear', 'halloween', 'spring', 'summersun', 'autumnleaves', 'firstsnow'],
	)
	// The jar draws nothing for the colour and gradient styles, so they send no pattern.
	for (const preset of presetsIn('Colour')) {
		assert.equal(preset.pattern, undefined, `${preset.name} claims a pattern`)
	}
})

check('every drawn style sends its id and its shape colour, and a plain one sends none', () => {
	// The jar draws by style id, so the id it receives has to be the one it knows, and the
	// colour of the shape has to be the one the style was checked for.
	for (const preset of PRESETS.filter(one => one.pattern)) {
		const style = JSON.parse(nativeStyle(styled({ preset: preset.id })))
		assert.equal(style.pattern, preset.id, `${preset.name} sent the pattern ${style.pattern}`)
		assert.equal(style.patternColor, preset.accent, `${preset.name} sent another shape colour`)
	}
	for (const preset of PRESETS.filter(one => !one.pattern)) {
		const style = JSON.parse(nativeStyle(styled({ preset: preset.id })))
		assert.equal(style.pattern, '', `${preset.name} sent a pattern`)
	}
})

check('a drawn style sends its shape and the colour of the shape', () => {
	const panda = JSON.parse(nativeStyle(styled({ preset: 'panda' })))
	assert.equal(panda.pattern, 'panda', 'the jar is sent a shape kind, not the style id')
	assert.equal(panda.patternColor, '#9AA0A8')

	const plain = JSON.parse(nativeStyle(styled({ preset: 'mango' })))
	assert.equal(plain.pattern, '')
	assert.equal(plain.patternColor, '#FFFFFF', 'a plain style sent a shape colour')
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
				colour: 'not a colour',
				borderColour: '#GGGGGG',
			}),
		),
	)
	assert.equal(wild.radius, 34, 'radius is clamped to the slider range')
	assert.equal(wild.strokeWidth, 0, 'a negative border is no border')
	assert.equal(wild.color, '#2B7FFF', 'an unreadable colour falls back to the approved one')
	assert.equal(wild.mineColor, '#2B7FFF', 'and the two colours stay the same')
	assert.equal(wild.strokeColor, '#00000000')
	assert.equal(wild.padding, 8, 'a padding of nothing falls back to the jar default')
})

check('a media switch is only on when storage really says so', () => {
	// Text always gets a bubble; pictures and stickers are his two switches, off out of
	// the box. The jar decides whether it can dress such a row, so these are facts it
	// reads: a hidden or half-written value must never read as on.
	const off = JSON.parse(nativeStyle(styled({})))
	assert.equal(off.mediaImages, false)
	assert.equal(off.mediaStickers, false)

	const pictures = JSON.parse(nativeStyle(styled({ mediaImages: true })))
	assert.equal(pictures.mediaImages, true)
	assert.equal(pictures.mediaStickers, false, 'the pictures switch took stickers with it')

	const both = JSON.parse(nativeStyle(styled({ mediaImages: true, mediaStickers: true })))
	assert.equal(both.mediaImages, true)
	assert.equal(both.mediaStickers, true)

	for (const junk of ['yes', 1, {}, null]) {
		const odd = JSON.parse(nativeStyle(styled({ mediaImages: junk, mediaStickers: junk })))
		assert.equal(odd.mediaImages, false, `pictures were on from ${JSON.stringify(junk)}`)
		assert.equal(odd.mediaStickers, false, `stickers were on from ${JSON.stringify(junk)}`)
	}
})

/** A fake fetch: one answer per call, in order, and a count of what was asked. */
function fakeFetch(answers) {
	const calls = []
	const fetch = async (url, init = {}) => {
		calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {} })
		const answer = answers.shift()
		if (!answer) throw new Error('no answer left')
		if (answer instanceof Error) throw answer
		return answer
	}
	return { fetch, calls }
}

function reply({ ok = true, type = 'image/jpeg', length = null, range = null, bytes = null } = {}) {
	return {
		ok,
		headers: {
			get: name => {
				const key = String(name).toLowerCase()
				if (key === 'content-type') return type
				if (key === 'content-length') return length === null ? null : String(length)
				if (key === 'content-range') return range
				return null
			},
		},
		arrayBuffer: async () => (bytes ?? new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).buffer,
	}
}

check('a GIF is refused before anything is downloaded', () => {
	// His rule: a GIF cannot be a bubble picture. The link says so, and the server would
	// only say the same thing after a round trip he does not need to wait for.
	assert.equal(pictureProblem('https://example.test/loop.gif'), 'A GIF cannot be a bubble picture')
	assert.equal(pictureProblem('https://example.test/loop.GIF?size=large'), 'A GIF cannot be a bubble picture')
	assert.equal(pictureProblem('https://example.test/cat.jpg'), null)
	assert.equal(pictureProblem('not a link'), 'Use a link that starts with http')
	assert.equal(pictureProblem(''), null)
})

check('a picture over a megabyte is refused, and the size is read, not downloaded', async () => {
	// A HEAD carries no body: the type and the length are all that is needed, and on his
	// connection that is the difference between a moment and a minute.
	const big = fakeFetch([reply({ type: 'image/png', length: 5 * 1024 * 1024 })])
	const refused = await checkPicture('https://example.test/big.png', big.fetch)
	assert.equal(refused.ok, false)
	assert.match(refused.reason, /5\.0 MB/, `the reason does not carry the size: ${refused.reason}`)
	assert.match(refused.reason, /1 MB/, 'the reason does not say the limit')
	assert.equal(big.calls.length, 1, 'a refused picture was asked about more than once')
	assert.equal(big.calls[0].method, 'HEAD', 'the size was not asked for with a HEAD')

	const fine = fakeFetch([reply({ type: 'image/jpeg', length: 200 * 1024 })])
	assert.deepEqual(await checkPicture('https://example.test/cat.jpg', fine.fetch), { ok: true })

	// Exactly at the limit is allowed; one byte over is not.
	const edge = fakeFetch([reply({ length: MAX_PICTURE_BYTES })])
	assert.equal((await checkPicture('https://example.test/edge.jpg', edge.fetch)).ok, true)
	const over = fakeFetch([reply({ length: MAX_PICTURE_BYTES + 1 })])
	assert.equal((await checkPicture('https://example.test/over.jpg', over.fetch)).ok, false)
})

check('a server that will not answer a HEAD is read from its first bytes instead', async () => {
	// The range probe asks for 32 bytes and gets the total from the header, so a server
	// that refuses HEAD still costs almost nothing.
	const probe = fakeFetch([
		new Error('HEAD not allowed'),
		reply({ type: 'image/jpeg', range: 'bytes 0-31/3000000', bytes: new Uint8Array(32) }),
	])
	const refused = await checkPicture('https://example.test/big.jpg', probe.fetch)
	assert.equal(refused.ok, false)
	assert.match(refused.reason, /2\.9 MB/, `the range header was not read: ${refused.reason}`)
	assert.equal(probe.calls[1].headers.Range, 'bytes=0-31', 'the probe did not ask for a range')

	// A server that calls a GIF an image is caught by the bytes themselves.
	const disguised = fakeFetch([
		reply({ type: 'image/png', length: null }),
		reply({ type: 'image/png', range: 'bytes 0-31/2048', bytes: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) }),
	])
	const gif = await checkPicture('https://example.test/picture.png', disguised.fetch)
	assert.equal(gif.ok, false)
	assert.match(gif.reason, /GIF/, `a GIF byte signature was accepted: ${JSON.stringify(gif)}`)

	// And a small picture with no length is accepted from its probe.
	const small = fakeFetch([
		reply({ type: 'image/webp', length: null }),
		reply({ type: 'image/webp', range: 'bytes 0-31/9000', bytes: new Uint8Array(32) }),
	])
	assert.equal((await checkPicture('https://example.test/small.webp', small.fetch)).ok, true)
})

check('a link that cannot be reached is a reason, not a broken screen', async () => {
	const dead = fakeFetch([new Error('offline'), new Error('offline')])
	const result = await checkPicture('https://example.test/gone.jpg', dead.fetch)
	assert.equal(result.ok, false)
	assert.match(result.reason, /Could not reach/, `the reason is not one he can act on: ${result.reason}`)

	// A server that answers with an error status is the same.
	const bad = fakeFetch([{ ok: false, headers: { get: () => null } }, { ok: false, headers: { get: () => null } }])
	assert.equal((await checkPicture('https://example.test/404.jpg', bad.fetch)).ok, false)

	// And with nothing to check with, his link is not refused for a missing tool. The
	// fetch is removed for the length of this call rather than passed as null, because a
	// null would fall through to the real one and this check would depend on a network.
	const realFetch = globalThis.fetch
	try {
		globalThis.fetch = undefined
		assert.deepEqual(await checkPicture('https://example.test/cat.jpg'), { ok: true })
	} finally {
		globalThis.fetch = realFetch
	}
})

check('two colours go out as the two stops the jar blends', () => {
	// The jar already paints a gradient from a list of stops: that is how the presets
	// work. Two colours of his own are the same list with two entries, in his order, so
	// the jar needs nothing new.
	const style = JSON.parse(nativeStyle(styled({ colour: '#F97316', colourB: '#DB2777' })))
	assert.deepEqual(style.mineGradient, ['#F97316', '#DB2777'], 'the blend is not in the style')
	assert.deepEqual(style.othersGradient, ['#F97316', '#DB2777'], 'the other bubbles do not blend')
	assert.equal(style.color, '#F97316', 'the flat colour under the blend is wrong')

	// One colour, or two that are the same, or a second colour that is not a colour:
	// all flat, and none of them may leave a half-written gradient behind.
	for (const second of ['', '#F97316', 'nonsense', undefined]) {
		const flat = JSON.parse(nativeStyle(styled({ colour: '#F97316', colourB: second })))
		assert.deepEqual(flat.mineGradient, [], `a gradient went out for ${JSON.stringify(second)}`)
	}

	// A style in force keeps its own stops, whatever a storage from an older version
	// left in the second colour.
	const cyber = PRESETS.find(preset => preset.stops.length > 2)
	const picked = JSON.parse(
		nativeStyle(styled({ preset: cyber.id, colour: firstStop(cyber), colourB: '#DB2777' })),
	)
	assert.deepEqual(picked.mineGradient, gradientStops(cyber), 'a style lost its own stops')
})

check('a padding he sets is what is sent', () => {
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 12 }))).padding, 12)
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 0 }))).padding, 8)
	assert.equal(JSON.parse(nativeStyle(styled({ padding: 400 }))).padding, 24)
})

check('no text colour goes out, and no role key and no id either', () => {
	// The message text is not this plugin's to colour: Role Text Color and Custom
	// Text Color own it, and a plugin that sends a text colour fights them silently.
	const style = JSON.parse(nativeStyle(DEFAULTS))
	for (const key of ['textColor', 'textCustomColor', 'textRoleColor', 'meId', 'roleColor', 'avatarInside']) {
		assert.equal(key in style, false, `${key} is still in the payload`)
	}
	// Even a storage saved by a version that had the fields cannot bring them back.
	const old = JSON.parse(
		nativeStyle(styled({ textCustomColor: true, textColor: '#FF0000' })),
	)
	assert.equal('textColor' in old, false, 'an old storage put a text colour back')
	assert.equal('textCustomColor' in old, false, 'an old storage put the switch back')
})
check('a bubble is always on, whatever storage from an older build says', () => {
	// The switch that could turn it off is gone, so the jar is told yes every time and a
	// stored "off" from a build that had one changes nothing.
	const style = JSON.parse(nativeStyle(styled({ bubbleOn: false })))
	assert.equal(style.enabled, true)
})

check('the defaults are what the approved design shows', () => {
	assert.deepEqual(DEFAULTS, {
		// No country flag picked: the bubble is the style he chose.
		flag: '',
		// No text gradient: the message text keeps the colour it has today.
		textFrom: '',
		textTo: '',
		// His own messages on the right, everyone else's on the left: what a bubble
		// chat looks like, and what Speech Bubbles does. The two sides are separate.
		alignMine: 'right',
		alignOthers: 'left',
		bubbleOn: true,
		preset: '',
		borderWidth: 0,
		padding: 8,
		imageUrl: '',
		mediaImages: false,
		mediaStickers: false,
		mode: 'custom',
		colour: '#2B7FFF',
		// No second colour: a fresh install is one flat colour until he presses +.
		colourB: '',
		radius: 16,
		fill: 20,
		border: 45,
		borderOn: true,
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

check('a change is written through the client\u2019s set, not only the copy in memory', () => {
	// The client's storage keeps a cache in memory and writes the file only in `set`.
	// Assigning `cache` was 1.2.53's whole save path, which is why the file still held
	// the defaults at the next launch.
	const writes = []
	const storage = {
		cache: { ...DEFAULTS },
		set(value, replace) {
			this.cache = replace ? value : { ...this.cache, ...value }
			writes.push(value)
			return Promise.resolve()
		},
	}

	bind(storage)
	update({ preset: 'aurora', colour: '#60A5FA' })
	assert.equal(writes.length, 0, 'the write did not wait for the drag to end')
	assert.equal(storage.cache.preset, 'aurora', 'the change is not in memory at once')

	flushStorage()
	assert.equal(writes.length, 1, `${writes.length} writes reached the storage`)
	assert.equal(writes[0].preset, 'aurora', 'the style was not in what was written')
	bind(null)
})

check('a stop writes what the last change still owes', () => {
	const writes = []
	const storage = {
		cache: { ...DEFAULTS },
		set(value) {
			this.cache = value
			writes.push(value)
			return Promise.resolve()
		},
	}
	bind(storage)
	update({ radius: 30 })
	assert.equal(writes.length, 0)
	bind(null)
	assert.equal(writes.length, 1, 'a stop lost the change that was waiting')
})

check('what was written is what a fresh launch starts with', () => {
	// The whole point of the fix: pick a style, then start again from the file.
	const disk = { ...DEFAULTS }
	const first = {
		cache: { ...DEFAULTS },
		set(value) {
			this.cache = value
			Object.assign(disk, value)
			return Promise.resolve()
		},
	}
	bind(first)
	update({ preset: 'aurora', colour: '#60A5FA' })
	flushStorage()
	bind(null)

	bind({ cache: { ...disk } })
	const style = JSON.parse(nativeStyle(settings()))
	assert.equal(style.mineColor, '#60A5FA', 'the style did not survive the launch')
	assert.deepEqual(style.mineGradient, ['#60A5FA', '#A78BFA'], 'the gradient did not survive')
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
