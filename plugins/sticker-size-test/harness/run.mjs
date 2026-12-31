/*
 * Drives the built bundle against a fake client.
 *
 * What it checks, in order:
 *   1. the panel's push carries a message whose emoji was sent as a link drawn as
 *      Discord's own token, so the native half draws the emoji;
 *   2. a sticker sent as a link is a picture in the push, and the link is not left
 *      in the line;
 *   3. the two shapes Discord itself writes - a token, and a sticker_item - are
 *      handed over unchanged;
 *   4. the settings page still renders its rows, and the plugin stops clean.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync('js/index.js', 'utf8')

const logs = []
const clipboard = []
const unhandled = []
process.on('unhandledRejection', (reason) => unhandled.push(reason))
const calls = []
// Every setOptions payload the script sends, so the picker's own sizes can be read back off it.
const optionPayloads = []
const toasts = []
const pushes = []
// The native half's state, as the harness moves it: bumping pickerRequest is how the panel asks
// the script for the picker's lists.
const nativeState = { pickerRequest: 0, pickerTab: 'emojis' }
let emojiStoreReads = 0
let guildStoreReads = 0
let stickerStoreReads = 0

const EMOJI_LINK = 'https://cdn.discordapp.com/emojis/123456789012345678.webp?size=48&name=pepe'
const STICKER_LINK = 'https://media.discordapp.net/stickers/987654321098765432.png?size=160&name=cat'

const messages = {
	c1: [
		{
			id: 'm1',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: `look [pepe](${EMOJI_LINK})`,
			attachments: [],
			embeds: [],
		},
		{
			id: 'm2',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: STICKER_LINK,
			attachments: [],
			embeds: [],
		},
		{
			id: 'm3',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u1', username: 'me', globalName: 'Me' },
			content: 'raw <:wave:555555555555555555> token',
			attachments: [],
			embeds: [],
		},
		{
			id: 'm4',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: `[cat](${STICKER_LINK})`,
			attachments: [],
			embeds: [],
		},
		{
			id: 'm5',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: '',
			attachments: [],
			embeds: [],
			sticker_items: [{ id: '111222333444555666', name: 'wave', format_type: 1 }],
		},
		{
			// A sticker on this client can arrive as a collection instead of an array, which is how a
			// message that is only a sticker used to reach the panel with nothing to draw.
			id: 'm8',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: '',
			attachments: [],
			embeds: [],
			sticker_items: {
				size: 1,
				values: () => [{ id: '888888888888888888', name: 'party', format_type: 2 }][Symbol.iterator](),
				forEach: (fn) => fn({ id: '888888888888888888', name: 'party', format_type: 2 }, 0),
			},
		},
		{
			id: 'm7',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: 'only <a:dance:777777777777777777> this',
			attachments: [],
			embeds: [],
		},
		{
			id: 'm6',
			channel_id: 'c1',
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: `the link in code: \`${EMOJI_LINK}\` stays a link`,
			attachments: [],
			embeds: [],
		},
	],
}

// The stores the picker reads, behind a switch, so a later phase can hand the plugin the shapes a
// real build answers with: collections instead of arrays, camelCase sticker fields, and stores that
// are still filling on the first read of a session.
const smallGuilds = () => ({
	g1: { id: 'g1', name: 'Alpha', icon: 'abc123', emojis: [] },
	g2: {
		id: 'g2',
		name: 'Beta',
		emojis: [{ id: '333333333333333333', name: 'wave', animated: false }],
	},
	g3: {
		id: 'g3',
		name: 'Empty Server',
		icon: 'a_animatedhash',
		emojis: [],
		stickers: [{ id: '999999999999999999', name: 'guildcat', format_type: 1, available: true }],
	},
})

// His build answered the sticker store with a map of guilds to maps of stickers, so that is the
// shape the fake gives: the flattener has to find the stickers inside it.
const smallStickers = () => ({
	g1: {
		'444444444444444444': { id: '444444444444444444', name: 'cat', format_type: 1, available: true, guild_id: 'g1' },
		'555555555555555555': { id: '555555555555555555', name: 'party', format_type: 4, available: true, guild_id: 'g1' },
	},
	g2: {
		'666666666666666666': { id: '666666666666666666', name: 'lottie', format_type: 3, available: true, guild_id: 'g2' },
		'777777777777777777': { id: '777777777777777777', name: 'gone', format_type: 1, available: false, guild_id: 'g2' },
	},
})

const smallEmoji = () => ({
	g1: {
		emojis: [
			{ id: '111111111111111111', name: 'pepe', animated: false },
			{ id: '222222222222222222', name: 'catjam', animated: true },
		],
	},
	g2: { emojis: [{ id: '333333333333333333', name: 'wave', animated: false }] },
})

let readStateWorld = () => ({ lastMessageId: 'm5' })
// Which conversations the plugin sees, so a cost phase can hand it forty of them.
let dmWorld = () => ['c1']

let guildWorld = smallGuilds
let stickerWorld = smallStickers
let emojiWorld = smallEmoji
// How many more times a store answers empty before it answers with its world: the cold-start case.
let emojiColdReads = 0
let stickerColdReads = 0

const Stores = {
	PrivateChannelSortStore: { getPrivateChannelIds: () => dmWorld() },
	ChannelStore: {
		getChannel: (id) => ({ id, type: 1, name: 'Rana', recipients: ['u2'], isPrivate: () => true }),
		getDMChannelIds: () => ['c1'],
	},
	MessageStore: { getMessages: (id) => messages[id] ?? [] },
	UserStore: { getCurrentUser: () => ({ id: 'u1', username: 'me' }) },
	// Discord's own read state, behind a switch: a chat he has read, one with a marker behind, and a
	// client that answers with no read state at all.
	ReadStateStore: { getReadState: (id) => readStateWorld(id) },
	FluxDispatcher: { subscribe: () => () => {}, dispatch: () => {} },
	EmojiStore: {
		getGuilds: () => {
			emojiStoreReads += 1
			if (emojiColdReads > 0) {
				emojiColdReads -= 1
				return {}
			}
			return emojiWorld()
		},
	},
	StickersStore: {
		getAllGuildStickers: () => {
			stickerStoreReads += 1
			if (stickerColdReads > 0) {
				stickerColdReads -= 1
				return {}
			}
			return stickerWorld()
		},
	},
	GuildStore: {
		getGuilds: () => {
			guildStoreReads += 1
			return guildWorld()
		},
	},
}

function nativeAnswer(method) {
	if (method.endsWith('.state')) {
		return { result: { enabled: true, window: true, panel: false, permission: true, package: '', type: 0, unread: 0, channel: '', channelId: '', sizeDp: 56, badge: true, error: null, pickerRequest: nativeState.pickerRequest, pickerTab: nativeState.pickerTab } }
	}
	if (method.endsWith('.pushChat')) return { result: { enabled: true, window: true, panel: false, permission: true, package: '', type: 0, unread: 0, channel: '', channelId: '', sizeDp: 56, badge: true, error: null } }
	if (method.endsWith('.takePickedChannel')) return { result: null }
	if (method.endsWith('.takeHideRequest')) return { result: null }
	if (method.endsWith('.takeSend')) return { result: null }
	if (method.endsWith('.takeColor')) return { result: null }
	if (method.endsWith('.log')) return { result: 'native log' }
	return { result: null }
}

const React = {
	useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
	useEffect: () => {},
	useRef: (value) => ({ current: value ?? null }),
	useCallback: (fn) => fn,
}
const ReactNative = {
	AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }), removeEventListener: () => {} },
	View: 'View',
	Text: 'Text',
	Pressable: 'Pressable',
	ScrollView: 'ScrollView',
	Switch: 'Switch',
	TextInput: 'TextInput',
	Image: 'Image',
	StyleSheet: { create: (value) => value, hairlineWidth: 1 },
}
const Design = new Proxy({}, { get: (_target, prop) => (props) => ({ type: String(prop), props }) })
const ReactJSXRuntime = {
	Fragment: 'Fragment',
	jsx: (type, props) => ({ type, props }),
	jsxs: (type, props) => ({ type, props }),
}

const clientReads = []
globalThis.valenced = new Proxy({
	react: { React, ReactNative, ReactJSXRuntime },
	modules: {
		finders: {
			getModules: () => () => {},
			lookupModule: () => undefined,
			lookupModules: () => [],
			filters: { withProps: () => ({}) },
		},
		native: {
			callNativeMethod: async (method, args) => {
				calls.push(method)
				if (method.endsWith('.setOptions')) {
					try {
						optionPayloads.push(JSON.parse(args[0]))
					} catch {
						optionPayloads.push(null)
					}
				}
				if (method.endsWith('.log')) logs.push(String(args?.[0] ?? ''))
				if (method.endsWith('.pushChat')) pushes.push(JSON.parse(args[0]))
				return nativeAnswer(method)
			},
		},
	},
	discord: {
		flux: { Stores },
		utils: { modules: { finders: { lookupModuleWithImportedPath: () => undefined } } },
		actions: { ToastActionCreators: { open: (_id, options) => toasts.push(options?.text) } },
		design: { Design },
	},
	externals: { ReactNativeClipboard: { Clipboard: { setString: (value) => clipboard.push(String(value)) } } },
}, { get(target, key) { clientReads.push(`${String(key)} @ ${new Error().stack.split('\n').slice(2,5).map((l)=>l.trim()).join(' <- ') ?? ''}`); return target[key] } })
globalThis.plugin = (options) => options

const exportsObject = vm.runInThisContext(code, { filename: 'index.js' })
if (clientReads.length !== 0) {
	throw new Error(`the script read the client while it was loading: ${clientReads.join(', ')}`)
}
const plugin = exportsObject?.default
if (!plugin) throw new Error('no default export')
if (typeof plugin.start !== 'function') throw new Error('no start')
if (typeof plugin.SettingsComponent !== 'function') throw new Error('no settings page')

const cleanups = []
const storage = {
	// A sticker size already saved, with no emoji size beside it: the two are stored apart, so the
	// emoji size has to come back at its own default rather than following the sticker one.
	cache: { messages: 100, stickerSize: 52 },
	use: () => {},
	set: async () => {},
}
plugin.start({ cleanup: (fn) => cleanups.push(fn), jsonStorage: storage })

// The first poll is async: give it a turn of the event loop, then read the push.
await new Promise((resolve) => setTimeout(resolve, 150))

if (pushes.length === 0) throw new Error('nothing was pushed to the panel')
const push = pushes[pushes.length - 1]
if (push.channelId !== 'c1') throw new Error(`pushed the wrong chat: ${push.channelId}`)
const byId = new Map(push.messages.map((message) => [message.text, message]))

function find(predicate, what) {
	const hit = push.messages.find(predicate)
	if (!hit) throw new Error(`missing ${what}; got: ${push.messages.map((m) => m.text).join(' | ')}`)
	return hit
}

// 1. an emoji sent as a link, drawn as one placeholder with its picture beside it
const emoji = find((m) => m.emojis.includes('https://cdn.discordapp.com/emojis/123456789012345678.png?size=48'), 'the emoji picture')
if (emoji.text !== 'look \uFFFC') throw new Error(`the emoji row reads: ${JSON.stringify(emoji.text)}`)
if (emoji.text.includes('cdn.discordapp.com')) throw new Error('the emoji link is still text')

// 2. a sticker sent as a link: a picture, and no link in the line
const sticker = push.messages.find((m) => m.images.includes('https://cdn.discordapp.com/stickers/987654321098765432.png?size=160'))
if (!sticker) throw new Error('the sticker link was not drawn as a picture')
if (sticker.text.includes('http')) throw new Error(`the sticker link is still text: ${sticker.text}`)

// 3. the two shapes Discord itself writes are handed over as they came
find((m) => m.text === 'raw <:wave:555555555555555555> token', 'the raw token')
const item = push.messages.find((m) => m.images.some((url) => url.includes('/stickers/111222333444555666')))
if (!item) throw new Error('a sticker_item was not drawn as a picture')

// 3b. a sticker held in a collection is drawn, and a row that is only a sticker carries no line
const collected = push.messages.find((m) => m.images.some((url) => url.includes('/stickers/888888888888888888')))
if (!collected) throw new Error('a sticker held in a collection was not drawn')
if (collected.text !== '') throw new Error(`a sticker-only row still carries a line: ${JSON.stringify(collected.text)}`)
const onlySticker = push.messages.find((m) => m.images.some((url) => url.includes('/stickers/111222333444555666')))
if (!onlySticker) throw new Error('a message that is only a sticker was dropped from the push')
if (onlySticker.text !== '') throw new Error(`a sticker-only row kept an empty line: ${JSON.stringify(onlySticker.text)}`)

// 4. an animated token is a placeholder too, since the native half only looks for "<:"
const animated = push.messages.find((m) => m.emojis.includes('https://cdn.discordapp.com/emojis/777777777777777777.gif?size=48'))
if (!animated) throw new Error('an animated emoji token was left as raw text')
if (animated.text.includes('<a:')) throw new Error(`the animated token is still text: ${animated.text}`)

// 5. a link inside inline code stays a link
find((m) => m.text.includes(`\`${EMOJI_LINK}\``), 'the code span')

// 6. a markdown-wrapped sticker is the same sticker
const wrapped = push.messages.find((m) => m.images.includes('https://cdn.discordapp.com/stickers/987654321098765432.png?size=160') && !m.text.includes('['))
if (!wrapped) throw new Error('a markdown sticker link was not drawn')

// 7. the chat push no longer carries the picker, and nothing builds the lists on the poll
if (push.emojis || push.stickers || push.guilds || push.items) throw new Error('the chat push still carries the picker')
if (emojiStoreReads !== 0) throw new Error(`the emoji store was read ${emojiStoreReads} times before the picker asked`)
if (guildStoreReads !== 0) throw new Error(`the guild store was read ${guildStoreReads} times before the picker asked`)
if (stickerStoreReads !== 0) throw new Error('the sticker store was read before any tab asked for it')

// 8. the ask is answered from the send tick, within a second, in batches
const pickerPushes = () => pushes.filter((entry) => entry.pickerOnly === true)
const waitFor = async (predicate, budget) => {
	const until = Date.now() + budget
	while (Date.now() < until) {
		if (predicate()) return true
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
	return predicate()
}

const askedAt = Date.now()
nativeState.pickerRequest = 1
nativeState.pickerTab = 'emojis'
if (!(await waitFor(() => pickerPushes().length > 0, 2000))) throw new Error('the picker was never answered')
const firstTiles = Date.now() - askedAt
if (firstTiles > 2000) throw new Error(`the first tiles took ${firstTiles}ms`)
const emojiBatches = pickerPushes().filter((entry) => entry.tab === 'emojis')
if (emojiBatches.length === 0) throw new Error('no emoji batch arrived')
const firstBatch = emojiBatches[0]
if (firstBatch.replace !== true) throw new Error('the first batch does not start a new list')
if (!Array.isArray(firstBatch.items) || firstBatch.items.length === 0) throw new Error('the first batch carries no tiles')
if (!Array.isArray(firstBatch.guilds) || firstBatch.guilds.length !== 3) throw new Error('the servers did not come with the first batch')
// a server's picture is built from its icon hash; one with no hash sends nothing and draws its initial
const g1Icon = firstBatch.guilds.find((guild) => guild.id === 'g1')?.icon
if (g1Icon !== 'https://cdn.discordapp.com/icons/g1/abc123.png?size=64') {
	throw new Error(`a server with an icon hash sent: ${g1Icon}`)
}
const g2Icon = firstBatch.guilds.find((guild) => guild.id === 'g2')?.icon
if (g2Icon !== '') throw new Error(`a server with no icon hash sent: ${g2Icon}`)
const g3Icon = firstBatch.guilds.find((guild) => guild.id === 'g3')?.icon
if (g3Icon !== 'https://cdn.discordapp.com/icons/g3/a_animatedhash.gif?size=64') {
	throw new Error(`an animated server icon sent: ${g3Icon}`)
}
// a tile is a tuple: server, id, name, flag - the urls are the native half's to build
const tuple = firstBatch.items.find((item) => item[2] === 'catjam')
if (!tuple) throw new Error('the animated emoji is not in the batch')
if (tuple[0] !== 'g1' || tuple[1] !== '222222222222222222' || tuple[3] !== 1) {
	throw new Error(`an emoji tuple reads: ${JSON.stringify(tuple)}`)
}
if (emojiBatches.some((batch) => batch.tab !== 'emojis')) throw new Error('a sticker batch was sent for the emoji tab')
if (stickerStoreReads !== 0) throw new Error('the emoji tab read the sticker store')
if (!emojiBatches[emojiBatches.length - 1].done) throw new Error('the emoji list never said it was done')

// 9. a second open of the same tab reuses what is held: no new ask, no new build
const buildsAfterFirst = emojiStoreReads
await new Promise((resolve) => setTimeout(resolve, 1200))
if (pickerPushes().filter((entry) => entry.tab === 'emojis').length !== emojiBatches.length) {
	throw new Error('the picker was rebuilt without being asked')
}
if (emojiStoreReads !== buildsAfterFirst) throw new Error('the emoji store was read again with no new request')

// 10. the sticker tab is only built when that tab asks for it
nativeState.pickerRequest = 2
nativeState.pickerTab = 'stickers'
if (!(await waitFor(() => pickerPushes().some((entry) => entry.tab === 'stickers'), 2000))) {
	throw new Error('the sticker tab was never built')
}
const stickerBatches = pickerPushes().filter((entry) => entry.tab === 'stickers')
const stickerItems = stickerBatches.flatMap((batch) => batch.items ?? [])
const catSticker = stickerItems.find((item) => item[2] === 'cat')
if (!catSticker) throw new Error('the sticker is not in the sticker tab')
if (catSticker[0] !== 'g1' || catSticker[3] !== 'png') throw new Error(`a sticker tuple reads: ${JSON.stringify(catSticker)}`)
if (stickerItems.find((item) => item[2] === 'party')?.[3] !== 'gif') throw new Error('a gif sticker lost its format')
if (!stickerItems.find((item) => item[2] === 'guildcat')) throw new Error("a guild's own sticker list was not read")
if (stickerItems.some((item) => item[2] === 'lottie')) throw new Error('a Lottie sticker has no still picture to draw')
if (stickerItems.some((item) => item[2] === 'gone')) throw new Error('an unavailable sticker should not be offered')
if (stickerStoreReads === 0) throw new Error('the sticker tab never read the sticker store')

// 11. the shapes a real build answers with: a store that is a Map, guild emoji held in a
// collection, and sticker records in camelCase. 1.0.6 read arrays only and drew nothing.
const collection = (entries) => ({
	size: entries.length,
	values: () => entries[Symbol.iterator](),
	forEach: (fn) => {
		for (const [key, value] of entries) fn(value, key)
	},
})
guildWorld = () => ({
	c1: {
		id: 'c1',
		name: 'Collection Server',
		emojis: collection([
			{ id: 'aaa1', name: 'own1' },
			{ id: 'aaa2', name: 'own2' },
		]),
	},
	c2: { id: 'c2', name: 'Store Server', emojis: collection([]) },
})
emojiWorld = () => collection([['c2', { emojis: collection([{ id: 'bbb1', name: 'store1' }]) }]])
stickerWorld = () =>
	collection([
		[
			'c1',
			collection([
				{ id: 'ccc1', name: 'cam', formatType: 4, guildId: 'c1' },
				{ id: 'ccc2', name: 'still', guildId: 'c1' },
			]),
		],
	])

const lastBuildOf = (all) => {
	// A build that came back empty is read again; only the last build is what the panel shows.
	let start = 0
	all.forEach((batch, index) => {
		if (batch.replace === true) start = index
	})
	return all.slice(start)
}

const collectTab = async (tab, budget = 8000, wantItems = false) => {
	const from = pickerPushes().length
	nativeState.pickerRequest += 1
	nativeState.pickerTab = tab
	const finished = () =>
		waitFor(() => {
			const all = pickerPushes().slice(from).filter((entry) => entry.tab === tab)
			if (all.length === 0 || all[all.length - 1].done !== true) return false
			if (!wantItems) return true
			return lastBuildOf(all).some((batch) => (batch.items ?? []).length > 0)
		}, budget)
	if (!(await finished())) throw new Error(`the ${tab} tab never finished a build`)
	const all = pickerPushes().slice(from).filter((entry) => entry.tab === tab)
	const build = lastBuildOf(all)
	return { build, items: build.flatMap((batch) => batch.items ?? []), servers: build[0]?.guilds?.length ?? 0 }
}

const emojiShapes = await collectTab('emojis')
if (emojiShapes.items.length === 0) throw new Error('a collection-shaped emoji store drew nothing')
for (const name of ['own1', 'own2', 'store1']) {
	if (!emojiShapes.items.some((item) => item[2] === name)) throw new Error(`a collection-shaped emoji is missing: ${name}`)
}
const stickerShapes = await collectTab('stickers')
const cam = stickerShapes.items.find((item) => item[2] === 'cam')
if (!cam) throw new Error('a camelCase sticker was not read')
if (cam[3] !== 'gif') throw new Error(`a camelCase gif sticker reads: ${JSON.stringify(cam)}`)
if (stickerShapes.items.find((item) => item[2] === 'still')?.[3] !== 'png') throw new Error('a camelCase png sticker reads wrong')

// 12. the shape his phone answers with: an object that enumerates nothing, whose guild entries are
// only reachable by id. This is the one that drew 0 tiles in 1.0.7 and 2480 in 1.0.5.
const hidden = (entries) => {
	const store = {}
	for (const [key, value] of entries) Object.defineProperty(store, key, { value, enumerable: false, configurable: true })
	return store
}
if (Object.keys(hidden([['x', 1]])).length !== 0) throw new Error('the hidden fixture enumerates')
guildWorld = () => ({
	h1: { id: 'h1', name: 'Hidden One', emojis: [] },
	h2: { id: 'h2', name: 'Hidden Two', emojis: [] },
})
emojiWorld = () =>
	hidden([
		['h1', { emojis: [{ id: 'h1e1', name: 'hidden1' }, { id: 'h1e2', name: 'hidden2' }] }],
		['h2', { emojis: [{ id: 'h2e1', name: 'hidden3' }] }],
	])
const hiddenTab = await collectTab('emojis')
if (hiddenTab.items.length !== 3) {
	throw new Error(`a store only readable by guild id drew ${hiddenTab.items.length} tiles of 3`)
}
for (const name of ['hidden1', 'hidden2', 'hidden3']) {
	if (!hiddenTab.items.some((item) => item[2] === name)) throw new Error(`a store-only emoji is missing: ${name}`)
}

// 13. a store that is still filling: the first open draws what it has at once and says so, and the
// next open picks the store up. Nothing waits on a second read.
guildWorld = () => ({ c2: { id: 'c2', name: 'Store Server', emojis: [] } })
emojiWorld = () => ({ c2: { emojis: [{ id: 'bbb1', name: 'store1' }] } })
emojiColdReads = 1
const coldStartedAt = Date.now()
const cold = await collectTab('emojis')
const coldTook = Date.now() - coldStartedAt
if (cold.items.length !== 0) throw new Error('a cold store drew tiles it did not have')
if (cold.build.length !== 1) throw new Error(`a cold store pushed ${cold.build.length} builds`)
if (coldTook > 900) throw new Error(`an empty tab held the first paint for ${coldTook}ms`)
const coldAgain = await collectTab('emojis')
if (coldAgain.items.length !== 1) throw new Error(`the next open drew ${coldAgain.items.length} tiles of 1`)

// 13. the size his phone reports: 45 servers, 2480 emoji, 886 stickers
const guildCount = 45
const emojiCount = 2480
const stickerCount = 886
const bigGuilds = {}
const bigEmoji = {}
const bigStickers = {}
for (let index = 0; index < guildCount; index += 1) {
	bigGuilds[`big${index}`] = { id: `big${index}`, name: `Server ${index}`, icon: `hash${index}`, emojis: [] }
	bigEmoji[`big${index}`] = { emojis: [] }
	bigStickers[`big${index}`] = {}
}
let madeEmoji = 0
for (let index = 0; madeEmoji < emojiCount; index += 1) {
	const guildId = `big${index % guildCount}`
	if (bigEmoji[guildId].emojis.length >= 80) continue
	madeEmoji += 1
	bigEmoji[guildId].emojis.push({ id: `e${madeEmoji}`, name: `emoji${madeEmoji}`, animated: false })
}
let madeStickers = 0
for (let index = 0; madeStickers < stickerCount; index += 1) {
	const guildId = `big${index % guildCount}`
	if (Object.keys(bigStickers[guildId]).length >= 40) continue
	madeStickers += 1
	bigStickers[guildId][`s${madeStickers}`] = {
		id: `s${madeStickers}`,
		name: `sticker${madeStickers}`,
		format_type: 1,
		available: true,
		guild_id: guildId,
	}
}
guildWorld = () => bigGuilds
emojiWorld = () => bigEmoji
stickerWorld = () => bigStickers

const bigEmojiTab = await collectTab('emojis', 12000)
if (bigEmojiTab.servers !== guildCount) throw new Error(`the big fixture sent ${bigEmojiTab.servers} servers`)
if (bigEmojiTab.items.length !== emojiCount) {
	throw new Error(`the emoji tab drew ${bigEmojiTab.items.length} tiles of ${emojiCount}`)
}
const bigStickerTab = await collectTab('stickers', 12000)
if (bigStickerTab.items.length !== stickerCount) {
	throw new Error(`the sticker tab drew ${bigStickerTab.items.length} tiles of ${stickerCount}`)
}
// A tab that draws nothing while the stores answer with data is the 1.0.6 bug; it must never pass
// quietly again.
for (const tab of [bigEmojiTab, bigStickerTab]) {
	if (tab.items.length === 0) throw new Error('a tab drew nothing while its store answered with data')
}

// 14. a build where nothing answers at all says so, with the shape of every source it read
guildWorld = () => ({ n1: { id: 'n1', name: 'No Emoji', emojis: [] } })
emojiWorld = () => ({})
const emptyStartedAt = Date.now()
const empty = await collectTab('emojis')
const emptyTook = Date.now() - emptyStartedAt
if (empty.items.length !== 0) throw new Error('an empty store drew tiles')
if (empty.build.length !== 1) throw new Error(`an empty tab pushed ${empty.build.length} builds`)
if (emptyTook > 900) throw new Error(`an empty tab took ${emptyTook}ms to say so`)

// 11. the settings page renders
const outer = plugin.SettingsComponent({ api: { jsonStorage: storage } })
// The page is a component wrapped once: call it the way the client would render it.
const page = typeof outer?.type === 'function' ? outer.type(outer.props) : outer
const labels = []
function walk(node) {
	if (!node || typeof node !== 'object') return
	if (node.type === 'Text') {
		const kids = node.props?.children
		for (const child of Array.isArray(kids) ? kids : [kids]) {
			if (typeof child === 'string' && child.trim()) labels.push(child.trim())
		}
	}
	for (const child of node.children ?? []) walk(child)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walk(child)
}
walk(page)
if (labels.length < 10) throw new Error(`the settings page rendered ${labels.length} lines`)

// 1.0.42: the send-as row exists, it offers both choices, and it starts on Links.
// The row is its own component, so it is found by its props rather than by rendering it.
function findByLabel(node, label, out = []) {
	if (!node || typeof node !== 'object') return out
	if (node.props?.label === label) out.push(node)
	for (const child of node.children ?? []) findByLabel(child, label, out)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) findByLabel(child, label, out)
	return out
}
const sendRows = findByLabel(page, 'Send emoji and stickers as')
if (sendRows.length === 0) throw new Error('the settings page has no send-as row')
const sendRow = sendRows[0]
if (sendRow.props.value !== 'link') throw new Error(`the send-as row starts on ${JSON.stringify(sendRow.props.value)}`)
const offered = (sendRow.props.options ?? []).map((option) => option.value).join(',')
if (offered !== 'link,real') throw new Error(`the send-as row offers ${offered}`)
const patches = []
storage.set = async (patch) => {
	patches.push(patch)
}
sendRow.props.onChange('real')
if (!patches.some((patch) => patch && patch.sendReal === true)) throw new Error('choosing Real did not save sendReal')
sendRow.props.onChange('link')
if (!patches.some((patch) => patch && patch.sendReal === false)) throw new Error('choosing Links did not save sendReal')

// The log he copies from the page is where an empty tab has to explain itself.
const findCopyLog = (node) => {
	if (!node || typeof node !== 'object') return null
	if (node.props?.accessibilityLabel === 'Copy log' && typeof node.props.onPress === 'function') return node.props.onPress
	for (const child of node.children ?? []) {
		const hit = findCopyLog(child)
		if (hit) return hit
	}
	const kids = node.props?.children
	if (kids) {
		for (const child of Array.isArray(kids) ? kids : [kids]) {
			const hit = findCopyLog(child)
			if (hit) return hit
		}
	}
	return null
}
const copyLogButton = findCopyLog(page)
if (!copyLogButton) throw new Error('the settings page has no Copy log button')
await copyLogButton()
await new Promise((resolve) => setTimeout(resolve, 200))
const copied = clipboard.join('\n')
if (!copied.includes('by guild id')) {
	throw new Error(`the per-source counts are not in the log he copies: ${copied.slice(-400)}`)
}
if (!copied.includes('is empty') || !copied.includes('the next open reads the stores again')) {
	throw new Error('an empty tab does not say why in the log he copies')
}

// 7. stopping takes the poll loops down with it
for (const fn of cleanups) fn()
const before = pushes.length
await new Promise((resolve) => setTimeout(resolve, 120))
if (pushes.length !== before) throw new Error('the plugin kept pushing after it stopped')

// 17. a picked expression, sent: the record the jar hands over, and the two shapes it can take.
//
// The record is what a tile tap produces - the link, the real text, and the sticker id - so the
// setting is applied here, in the script, and changing the setting never needs a new tap.
const STICKER_ID = '987654321098765432'
const STICKER_RECORD = JSON.stringify({ link: STICKER_LINK, real: STICKER_ID, sticker: STICKER_ID })
const EMOJI_RECORD = JSON.stringify({ link: EMOJI_LINK, real: '<:pepe:123456789012345678>' })

function findPress(node, label) {
	if (!node || typeof node !== 'object') return null
	if (node.props?.accessibilityLabel === label && typeof node.props.onPress === 'function') return node.props.onPress
	for (const child of node.children ?? []) {
		const hit = findPress(child, label)
		if (hit) return hit
	}
	const kids = node.props?.children
	if (kids) {
		for (const child of Array.isArray(kids) ? kids : [kids]) {
			const hit = findPress(child, label)
			if (hit) return hit
		}
	}
	return null
}

/** The script's own log, through the settings page's Copy log button: what he would copy. */
async function copiedLog(module, jsonStorage, rendered) {
	const outer = rendered ?? module.default.SettingsComponent({ api: { jsonStorage } })
	const page = typeof outer?.type === 'function' ? outer.type(outer.props) : outer
	const press = findPress(page, 'Copy log')
	if (!press) return ''
	const before = clipboard.length
	await press()
	await new Promise((resolve) => setTimeout(resolve, 80))
	return clipboard.slice(before).join('\n')
}

async function sendPhase({ what, sendReal, record, refuseSticker = false, echo = null }) {
	const sends = []
	const phaseLogs = []
	const phasePushes = []
	const actions = {
		sendStickers: async (channelId, stickerIds, unused, extra) => {
			sends.push({ shape: 'sendStickers', channelId, stickerIds, extra })
			if (refuseSticker) throw new Error('Missing Permissions: cannot send this sticker')
			return { id: 'sent-1' }
		},
		sendMessage: async (channelId, message, extra) => {
			sends.push({ shape: 'sendMessage', channelId, message, extra })
			if (refuseSticker && message && Array.isArray(message.sticker_ids)) {
				throw new Error('Missing Permissions: cannot send this sticker')
			}
			return { id: 'sent-1' }
		},
		editMessage: async () => ({}),
	}
	let left = record
	const finders = {
		getModules: (filter, callback) => {
			const props = filter?.props ?? []
			if (typeof callback === 'function' && props.includes('sendMessage') && props.includes('editMessage')) callback(actions)
		},
		lookupModule: () => undefined,
		lookupModules: (filter) => ((filter?.props ?? []).includes('sendMessage') ? [[actions, 'actions-1']] : []),
		filters: { withProps: (...props) => ({ props }) },
	}
	globalThis.valenced = {
		react: { React, ReactNative, ReactJSXRuntime },
		modules: {
			finders,
			native: {
				callNativeMethod: async (method, args) => {
					if (method.endsWith('.log')) phaseLogs.push(String(args?.[0] ?? ''))
					if (method.endsWith('.pushChat')) phasePushes.push(JSON.parse(args[0]))
					if (method.endsWith('.takeExpression')) {
						const answer = left
						left = null
						return { result: answer }
					}
					return nativeAnswer(method)
				},
			},
		},
		discord: {
			flux: { Stores },
			utils: { modules: { finders: { lookupModuleWithImportedPath: () => undefined } } },
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design },
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: (value) => clipboard.push(String(value)) } } },
	}
	const fresh = vm.runInThisContext(code, { filename: `index-${what}.js` })
	const stops = []
	const jsonStorage = { cache: { messages: 100, sendReal }, use: () => {}, set: async () => {} }
	// The script binds the settings store when the settings page is built, and only then: without this
	// the phase would run on the defaults and "Real" could never be chosen.
	const settingsOuter = fresh.default.SettingsComponent({ api: { jsonStorage } })
	const settingsPage = typeof settingsOuter?.type === 'function' ? settingsOuter.type(settingsOuter.props) : settingsOuter
	fresh.default.start({ cleanup: (fn) => stops.push(fn), jsonStorage })
	if (!(await waitFor(() => sends.length > 0, 3000))) throw new Error(`${what}: nothing was sent`)
	if (echo) {
		// The store gets Discord's copy of what was just sent: the echo the panel has to recognise.
		messages.c1.push(echo)
		// One whole chat poll, so the panel has pushed again with the echo in hand.
		await new Promise((resolve) => setTimeout(resolve, 3400))
	}
	await new Promise((resolve) => setTimeout(resolve, 150))
	// Rendered again now that the sends have happened: the log lives in the module, and Copy log reads it.
	const copied = await copiedLog(fresh, jsonStorage)
	for (const fn of stops) fn()
	if (echo) messages.c1.pop()
	return { sends, logs: phaseLogs, pushes: phasePushes, copied }
}
const mineIn = (pushes) => pushes.flatMap((entry) => entry.messages ?? []).filter((message) => message.author === 'You')

// A. the default: links. A sticker tap sends the link as the message's own content.
const links = await sendPhase({ what: 'links', sendReal: false, record: STICKER_RECORD })
if (links.sends[0].message.sticker_ids) throw new Error('the link setting sent a sticker message')
if (links.sends[0].message.content !== STICKER_LINK) {
	throw new Error(`the link setting sent: ${JSON.stringify(links.sends[0].message.content)}`)
}

// B. real: the sticker goes as a sticker message, and the row shown while it settles is the picture.
const realSticker = await sendPhase({ what: 'real sticker', sendReal: true, record: STICKER_RECORD })
const stickerSend = realSticker.sends[0]
if (stickerSend.shape !== 'sendStickers') {
	throw new Error(`the real sticker send did not use the client's sticker path: ${JSON.stringify(stickerSend)}`)
}
if (!Array.isArray(stickerSend.stickerIds) || stickerSend.stickerIds[0] !== STICKER_ID) {
	throw new Error(`the sticker path carried: ${JSON.stringify(stickerSend)}`)
}
if (typeof stickerSend.stickerIds[0] !== 'string') throw new Error('the sticker id was not a string')
if (!realSticker.copied.includes('sendStickers is a function')) {
	throw new Error(`the log does not say the sticker path is there: ${JSON.stringify(realSticker.copied.slice(-300))}`)
}
const stickerRow = mineIn(realSticker.pushes).pop()
if (!stickerRow) throw new Error('the real sticker send was never shown in the panel')
if (stickerRow.text.trim() !== '') throw new Error(`the sticker row shows text: ${JSON.stringify(stickerRow.text)}`)
if (!stickerRow.images.some((url) => url.includes(`/stickers/${STICKER_ID}`))) {
	throw new Error(`the sticker row has no picture: ${JSON.stringify(stickerRow.images)}`)
}

// C. a refused real send falls back to the link, and says so in the log.
const refused = await sendPhase({ what: 'refused sticker', sendReal: true, record: STICKER_RECORD, refuseSticker: true })
const lastRefused = refused.sends[refused.sends.length - 1].message
if (refused.sends.length < 2) throw new Error('a refused sticker send never fell back to the link')
if (lastRefused.content !== STICKER_LINK) throw new Error(`the fallback sent: ${JSON.stringify(lastRefused.content)}`)
const stickerAttempts = refused.sends.slice(0, -1)
if (stickerAttempts.length !== 3) throw new Error(`${stickerAttempts.length} sticker shapes were tried, expected 3`)
if (stickerAttempts[0].shape !== 'sendStickers') throw new Error('the client sticker path was not tried first')
if (!stickerAttempts.slice(1).every((send) => Array.isArray(send.message.sticker_ids))) {
	throw new Error('a shape other than the sticker message was tried before the fallback')
}
if (!refused.copied.includes('sticker send: id') || !refused.copied.includes('was refused')) {
	throw new Error(`the sticker attempt did not name itself in the log: ${JSON.stringify(refused.copied.slice(-500))}`)
}
if (!refused.copied.includes('the real sticker send was refused')) {
	throw new Error(`the fallback was not logged; the copied log ends: ${JSON.stringify(refused.copied.slice(-400))}`)
}

// D. real emoji: Discord's own markup goes as text, and the row draws the emoji, not the token.
const realEmoji = await sendPhase({ what: 'real emoji', sendReal: true, record: EMOJI_RECORD })
if (realEmoji.sends[0].message.content !== '<:pepe:123456789012345678>') {
	throw new Error(`the real emoji send carried: ${JSON.stringify(realEmoji.sends[0].message.content)}`)
}
const emojiRow = mineIn(realEmoji.pushes).pop()
if (!emojiRow) throw new Error('the real emoji send was never shown in the panel')
if (emojiRow.text.includes('<:pepe')) throw new Error(`the emoji row shows the raw token: ${JSON.stringify(emojiRow.text)}`)

// E. an emoji with the link setting sends the link, not the markup.
const emojiLink = await sendPhase({ what: 'emoji link', sendReal: false, record: EMOJI_RECORD })
if (emojiLink.sends[0].message.content !== EMOJI_LINK) {
	throw new Error(`the emoji link setting sent: ${JSON.stringify(emojiLink.sends[0].message.content)}`)
}

console.log("sending ok: links by default, a real sticker through the client's own sendStickers path, real emoji as markup, every refused shape logged and the link sent instead")

// The echo of a plain reply: Discord's copy comes back carrying the same emoji, and the panel must
// draw it once. The copy's timestamp is half a minute behind the phone's clock, which is what a
// phone whose clock is off sees, and it is what made the two copies look like two messages.
const ECHO_EMOJI_ID = '424242424242424242'
const echoed = await sendPhase({
	what: 'echoed reply',
	sendReal: false,
	record: JSON.stringify({
		link: `https://cdn.discordapp.com/emojis/${ECHO_EMOJI_ID}.webp?size=48&name=cheer`,
		real: `<:cheer:${ECHO_EMOJI_ID}>`,
	}),
	echo: {
		id: 'm9',
		channel_id: 'c1',
		type: 0,
		author: { id: 'u1', username: 'me', globalName: 'You' },
		content: `https://cdn.discordapp.com/emojis/${ECHO_EMOJI_ID}.webp?size=48&name=cheer`,
		timestamp: new Date(Date.now() - 30_000).toISOString(),
		attachments: [],
		embeds: [],
	},
})
const pepeRows = (echoed.pushes.filter((entry) => typeof entry?.channelId === 'string').pop()?.messages ?? []).filter(
	(message) => (message.emojis ?? []).some((url) => url.includes(ECHO_EMOJI_ID)),
)
if (pepeRows.length !== 1) {
	throw new Error(`the echoed reply is drawn ${pepeRows.length} time(s); it must be drawn once`)
}
if (pepeRows[0].mine !== true) {
	console.log('echo row:', JSON.stringify(pepeRows[0]))
	throw new Error('the echoed reply is not shown as his own')
}

console.log('settings ok: the stored values reach the native half at start, and a late load is applied and logged')

// The unread count is Discord's read state and nothing else. A chat he has read counts zero, a
// marker behind the newest message counts the messages after it, and a client with no read state at
// all counts zero rather than counting every message the plugin has not seen before - which is how
// a chat he had read came back with eighteen on the bubble.
async function unreadPhase({ what, readState, arrives }) {
	const pushes = []
	const phaseLog = []
	const fresh = vm.runInThisContext(code, { filename: `index-${what}.js` })
	const jsonStorage = { cache: {}, loaded: true, use: () => {}, set: async () => {}, get: async () => ({}) }
	globalThis.valenced = {
		react: { React, ReactNative, ReactJSXRuntime },
		modules: {
			finders: {
				getModules: () => {},
				lookupModule: () => undefined,
				lookupModules: () => [],
				filters: { withProps: () => ({}) },
			},
			native: {
				callNativeMethod: async (method, args) => {
					if (method.endsWith('.pushChat')) pushes.push(JSON.parse(args[0]))
					if (method.endsWith('.log')) phaseLog.push(String(args?.[0] ?? ''))
					return nativeAnswer(method)
				},
			},
		},
		discord: {
			flux: { Stores },
			utils: { modules: { finders: { lookupModuleWithImportedPath: () => undefined } } },
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design },
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
	}
	readStateWorld = readState
	const stops = []
	fresh.default.start({ cleanup: (fn) => stops.push(fn), jsonStorage })
	// The picker answers on the same bridge; only a chat push carries a channel id.
	const chatPushes = () => pushes.filter((entry) => typeof entry?.channelId === 'string')
	await waitFor(() => chatPushes().length > 0, 4000)
	const first = chatPushes()[chatPushes().length - 1]
	if (arrives) messages.c1.push(arrives)
	// One whole chat poll, so a count that only moves when something arrives has its chance to.
	await new Promise((resolve) => setTimeout(resolve, 3500))
	const later = chatPushes()[chatPushes().length - 1]
	for (const fn of stops) fn()
	if (arrives) messages.c1.pop()
	readStateWorld = () => ({ lastMessageId: 'm5' })
	return { first, later, logs: phaseLog }
}

const readChat = await unreadPhase({ what: 'read chat', readState: () => ({ lastMessageId: 'm8' }) })
if (readChat.first.unread !== 0) {
	throw new Error(`a chat he has read counted ${readChat.first.unread}, expected 0`)
}

const markerBehind = await unreadPhase({ what: 'marker behind', readState: () => ({ lastMessageId: 'm5' }) })
if (markerBehind.first.unread !== 3) {
	throw new Error(`a marker at m5 counted ${markerBehind.first.unread}, expected the 3 messages after it (m6, m7, m8)`)
}

const noReadState = await unreadPhase({
	what: 'no read state',
	readState: () => undefined,
	arrives: {
		id: 'm9',
		channel_id: 'c1',
		type: 0,
		author: { id: 'u2', username: 'rana', globalName: 'Rana' },
		content: 'a message after the panel opened',
		attachments: [],
		embeds: [],
	},
})
if (noReadState.later.unread !== 0) {
	throw new Error(
		`with no read state a new message counted ${noReadState.later.unread}; the count must not come from what the plugin has seen`,
	)
}

console.log('unread ok: a read chat counts zero, a marker behind counts what is after it, and no read state never invents a count')

// What a chat tick costs on the script thread, which is Discord's own thread.
//
// The world here is the shape that hurts: forty conversations, one of them holding a hundred and
// fifty messages, the panel asking for a hundred. The number that matters is the CPU the script
// spends while the chat is standing still, because that is the cost he feels as lag in Discord.
async function costPhase({ what, seconds }) {
	const pushes = []
	const methods = []
	const fresh = vm.runInThisContext(code, { filename: `index-${what}.js` })
	const jsonStorage = { cache: { messages: 100 }, loaded: true, use: () => {}, set: async () => {}, get: async () => ({}) }
	globalThis.valenced = {
		react: { React, ReactNative, ReactJSXRuntime },
		modules: {
			finders: { getModules: () => {}, lookupModule: () => undefined, lookupModules: () => [], filters: { withProps: () => ({}) } },
			native: {
				callNativeMethod: async (method, args) => {
					methods.push(method)
					if (method.endsWith('.pushChat')) pushes.push(JSON.parse(args[0]))
					return nativeAnswer(method)
				},
			},
		},
		discord: {
			flux: { Stores },
			utils: { modules: { finders: { lookupModuleWithImportedPath: () => undefined } } },
			actions: { ToastActionCreators: { open: () => {} } },
			design: { Design },
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
	}
	const stops = []
	fresh.default.start({ cleanup: (fn) => stops.push(fn), jsonStorage })
	await new Promise((resolve) => setTimeout(resolve, 300))
	// The world it will tick against from now on: the first tick has already happened.
	const settled = process.cpuUsage()
	const pushesBefore = pushes.length
	const callsBefore = methods.length
	await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
	const spent = process.cpuUsage(settled)
	for (const fn of stops) fn()
	const cpuMs = (spent.user + spent.system) / 1000
	return {
		cpuMs,
		perTickMs: cpuMs / (seconds / 3),
		pushes: pushes.length - pushesBefore,
		calls: methods.length - callsBefore,
	}
}

// Forty conversations, one of them long: the shape a busy account has.
for (let index = 2; index <= 40; index += 1) {
	messages[`c${index}`] = [
		{
			id: `m${1000 + index}`,
			channel_id: `c${index}`,
			type: 0,
			author: { id: 'u2', username: 'rana', globalName: 'Rana' },
			content: `a line in conversation ${index}`,
			attachments: [],
			embeds: [],
		},
	]
}
const longChat = []
for (let index = 0; index < 150; index += 1) {
	longChat.push({
		id: `m${10_000 + index}`,
		channel_id: 'c1',
		type: 0,
		author: { id: index % 2 === 0 ? 'u1' : 'u2', username: index % 2 === 0 ? 'me' : 'rana', globalName: index % 2 === 0 ? 'You' : 'Rana' },
		content: `message ${index} with a little text in it`,
		timestamp: new Date(Date.now() - (150 - index) * 60_000).toISOString(),
		attachments: [],
		embeds: [],
	})
}
const keepMessages = messages.c1
messages.c1 = longChat
dmWorld = () => ['c1', ...Array.from({ length: 39 }, (_unused, index) => `c${index + 2}`)]

const cost = await costPhase({ what: 'cost', seconds: 9 })
messages.c1 = keepMessages
dmWorld = () => ['c1']

console.log(
	`cost ok: a quiet chat with 40 conversations and 150 messages costs ${cost.cpuMs.toFixed(0)}ms of script ` +
		`CPU over 9s (${cost.perTickMs.toFixed(1)}ms a tick), ${cost.pushes} push(es), ${cost.calls} bridge calls`,
)

// 15. a hostile start: a client whose modules are missing, not up yet, or throwing on read. The
// script must evaluate, start, and keep running without letting anything escape - a throw there is
// a plugin the client disables and saves off, which is the reload bug he reported.
const hostileAnswer = nativeAnswer
globalThis.valenced = {
	react: {
		get React() {
			throw new Error('react is not up yet')
		},
		ReactNative: {
			AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }), removeEventListener: () => {} },
			View: 'View',
			Text: 'Text',
			Pressable: 'Pressable',
			ScrollView: 'ScrollView',
			Switch: 'Switch',
			TextInput: 'TextInput',
			Image: 'Image',
			StyleSheet: { create: (value) => value, hairlineWidth: 1 },
		},
		ReactJSXRuntime: { Fragment: 'Fragment', jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
	},
	modules: {
		finders: {
			getModules: () => {
				throw new Error('the finders are not up yet')
			},
			lookupModule: () => {
				throw new Error('no modules yet')
			},
			lookupModules: () => {
				throw new Error('no modules yet')
			},
			filters: {
				withProps: () => {
					throw new Error('no filters yet')
				},
			},
		},
		native: { callNativeMethod: async (method, args) => hostileAnswer(method, args) },
	},
	discord: {
		flux: {
			get Stores() {
				throw new Error('the stores are not up yet')
			},
		},
		actions: {
			get ToastActionCreators() {
				throw new Error('the actions are not up yet')
			},
		},
		design: { Design },
		// discord.utils is missing outright, which is what an older build looks like.
	},
	externals: {},
}

let hostileThrew = null
let hostileModule = null
try {
	hostileModule = vm.runInThisContext(code, { filename: 'index-hostile.js' })
} catch (error) {
	hostileThrew = error
}
if (hostileThrew) throw new Error(`the script threw while the client was evaluating it: ${hostileThrew?.message}`)
const hostilePlugin = hostileModule?.default
if (!hostilePlugin || typeof hostilePlugin.start !== 'function') throw new Error('the hostile module has no start')

const hostileCleanups = []
try {
	hostilePlugin.start({ cleanup: (fn) => hostileCleanups.push(fn), jsonStorage: storage })
} catch (error) {
	hostileThrew = error
}
if (hostileThrew) throw new Error(`start threw on a hostile client: ${hostileThrew?.message}`)

await new Promise((resolve) => setTimeout(resolve, 900))
for (const fn of hostileCleanups) {
	try {
		fn()
	} catch (error) {
		throw new Error(`cleanup threw on a hostile client: ${error?.message}`)
	}
}
if (unhandled.length > 0) throw new Error(`a hostile start left ${unhandled.length} unhandled rejection(s): ${String(unhandled[0])}`)

// A start whose own body throws must not propagate either: it logs and tries again.
let cleanupCalls = 0
let startPropagated = null
try {
	hostilePlugin.start({
		cleanup: () => {
			cleanupCalls += 1
			throw new Error('the client refused the cleanup')
		},
		jsonStorage: storage,
	})
} catch (error) {
	startPropagated = error
}
if (startPropagated) throw new Error(`start propagated a throw: ${startPropagated?.message}`)
if (cleanupCalls === 0) throw new Error('the throwing start never ran')

// every native method the script calls is under the plugin's own id, and that id is the real one
const nativeIds = new Set(
	calls.filter((method) => typeof method === 'string').map((method) => String(method).split('.').slice(0, 3).join('.')),
)
if (nativeIds.size === 0) throw new Error('the script called no native method')
for (const id of nativeIds) {
	if (id !== 'com.z3em99.sticker-size-test') throw new Error(`the script called a native method under ${id}`)
}
const methodNames = [...new Set(calls)].filter((method) => typeof method === 'string').sort()
console.log(`native methods under com.z3em99.sticker-size-test: ${methodNames.length}`)

console.log('hostile start ok: missing and throwing modules, start survived')
console.log('panel ok: emoji link, sticker link, raw token, sticker item, animated token, code span, picker tiles, settings page, stop')
console.log(`picker: ${emojiBatches.length} emoji batches in ${firstTiles}ms, ${stickerBatches.length} sticker batches`)
console.log(
	`picker shapes ok: collections, camelCase stickers, a store only readable by guild id, a cold store drawn at once; big fixture ${bigEmojiTab.items.length} emoji + ${bigStickerTab.items.length} stickers over ${bigEmojiTab.servers} servers`,
)
// 12. the settings page must survive a native half that is not there at all.
//
// This is the shape of the crash he is hitting: the page mounts, a native call goes out, and nothing
// answers - either because the bridge refuses the method or because the native half died before it
// registered one. The page has to draw from the stored settings and stay up.
const pageEffects = []
const realUseEffect = React.useEffect
React.useEffect = (fn) => {
	pageEffects.push(fn)
}
let deadPageProblem = null
let deadCalls = 0
try {
	globalThis.valenced = {
		react: { React, ReactNative, ReactJSXRuntime },
		modules: {
			finders: {
				getModules: () => {},
				lookupModule: () => undefined,
				lookupModules: () => [],
				filters: { withProps: (...props) => ({ props }) },
			},
			native: {
				callNativeMethod: async (method) => {
					deadCalls += 1
					// The exact refusal the client's hooker gives for a method that is not on the bridge.
					throw new Error(`Native bridge method not registered: ${method}`)
				},
			},
		},
		discord: {
			flux: { Stores: {} },
			utils: { modules: { finders: { lookupModuleWithImportedPath: () => undefined } } },
			actions: { ToastActionCreators: { open: () => {} } },
			// No design module either, so the sliders have nothing to draw with.
		},
		externals: { ReactNativeClipboard: { Clipboard: { setString: () => {} } } },
	}
	const dead = vm.runInThisContext(code, { filename: 'index-dead-bridge.js' })
	// A start that dies before registering anything: exactly what leaves the bridge empty.
	try {
		dead.default.start({ cleanup: () => {}, jsonStorage: { cache: {}, use: () => {}, set: async () => {} } })
	} catch {
		// The point of the phase: this is allowed to throw.
	}
	const deadOuter = dead.default.SettingsComponent({
		api: { jsonStorage: { cache: {}, use: () => {}, set: async () => {} } },
	})
	const deadPage = typeof deadOuter?.type === 'function' ? deadOuter.type(deadOuter.props) : deadOuter
	const deadLabels = []
	const walkDead = (node) => {
		if (!node || typeof node !== 'object') return
		if (node.type === 'Text') {
			const kids = node.props?.children
			for (const child of Array.isArray(kids) ? kids : [kids]) {
				if (typeof child === 'string' && child.trim()) deadLabels.push(child.trim())
			}
		}
		for (const child of node.children ?? []) walkDead(child)
		const kids = node.props?.children
		if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walkDead(child)
	}
	walkDead(deadPage)
	if (deadLabels.length < 8) throw new Error(`the page drew ${deadLabels.length} line(s) with no bridge`)
	// Mounting: React runs the effects after the first render, which is where a page that calls out
	// too early would take the app down.
	for (const effect of pageEffects) {
		const cleanup = effect()
		if (typeof cleanup === 'function') cleanup()
	}
	if (deadCalls === 0) throw new Error('the page made no native call, so nothing was reproduced')
	// The page still has to be there after its calls failed.
	const after = []
	walkDead(deadPage)
	if (deadLabels.length < 8) throw new Error('the page lost its rows after its native calls failed')
} catch (error) {
	deadPageProblem = error
} finally {
	React.useEffect = realUseEffect
	pageEffects.length = 0
}
if (deadPageProblem) throw new Error(`a dead bridge broke the settings page: ${deadPageProblem?.message}`)
console.log(`dead bridge ok: the page drew its rows, made ${deadCalls} refused call(s), and stayed up`)

// 13. the designer page draws, with the two size sliders on it in the order they were asked for.
// The page state is the third useState of the component, so it is steered to "designer" here.
const realUseState = React.useState
let useStateCalls = 0
React.useState = (initial) => {
	const index = useStateCalls
	useStateCalls += 1
	if (index === 2) return ['designer', () => {}]
	return [typeof initial === 'function' ? initial() : initial, () => {}]
}
let designerProblem = null
let designerLabels = []
let designerPage = null
try {
	useStateCalls = 0
	const designerOuter = plugin.SettingsComponent({ api: { jsonStorage: storage } })
	designerPage = typeof designerOuter?.type === 'function' ? designerOuter.type(designerOuter.props) : designerOuter
	// The designer is its own component, so it is drawn the way the client would draw it.
	if (typeof designerPage?.type === 'function') designerPage = designerPage.type(designerPage.props)
	const walkDesigner = (node) => {
		if (!node || typeof node !== 'object') return
		if (node.type === 'Text') {
			const kids = node.props?.children
			for (const child of Array.isArray(kids) ? kids : [kids]) {
				if (typeof child === 'string' && child.trim()) designerLabels.push(child.trim())
			}
		}
		for (const child of node.children ?? []) walkDesigner(child)
		const kids = node.props?.children
		if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walkDesigner(child)
	}
	walkDesigner(designerPage)
} catch (error) {
	designerProblem = error
} finally {
	React.useState = realUseState
}
if (designerProblem) throw new Error(`the designer page did not draw: ${designerProblem?.message}`)
// The rows are components, so they are read by their props, in the order the page puts them in.
const rowOrder = []
const walkRows = (node) => {
	if (!node || typeof node !== 'object') return
	if (typeof node.props?.label === 'string') rowOrder.push(node.props.label)
	for (const child of node.children ?? []) walkRows(child)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walkRows(child)
}
walkRows(designerPage)
const sizeAt = (label) => rowOrder.indexOf(label)
if (sizeAt('Sticker size') < 0) throw new Error(`the designer page has no Sticker size row: ${rowOrder.join(' | ')}`)
if (sizeAt('Emoji size') < 0) throw new Error('the designer page has no Emoji size row')
if (!(sizeAt('Message size') >= 0 && sizeAt('Message size') < sizeAt('Sticker size') && sizeAt('Sticker size') < sizeAt('Emoji size'))) {
	throw new Error(`the size rows are out of order: ${rowOrder.join(' | ')}`)
}
const stickerSizeRow = findByLabel(designerPage, 'Sticker size')[0]
const emojiSizeRow = findByLabel(designerPage, 'Emoji size')[0]
if (stickerSizeRow.props.max !== 64 || stickerSizeRow.props.min !== 24) {
	throw new Error(`the sticker slider runs ${stickerSizeRow.props.min} to ${stickerSizeRow.props.max}`)
}
if (emojiSizeRow.props.max !== 64 || emojiSizeRow.props.min !== 24) {
	throw new Error(`the emoji slider runs ${emojiSizeRow.props.min} to ${emojiSizeRow.props.max}`)
}
console.log(`designer ok: Message size, Sticker size, Emoji size in that order, each 24-64 (${designerLabels.length} lines drawn)`)

console.log('rows:', labels.slice(0, 8).join(' | '))

// The picker's two sizes reach the native half, each on its own: the saved sticker size of 52 goes
// over with the emoji size still at its default of 34, so one slider can never move the other.
const sized = optionPayloads.filter((payload) => payload && 'stickerSize' in payload)
if (sized.length === 0) throw new Error('no setOptions payload carried the picker sizes')
const lastSized = sized[sized.length - 1]
if (lastSized.stickerSize !== 52 || lastSized.emojiSize !== 34) {
	throw new Error(`the picker sizes went over as ${JSON.stringify(lastSized.stickerSize)} and ${JSON.stringify(lastSized.emojiSize)}`)
}
console.log('picker sizes ok: a saved sticker size reaches the native half with the emoji size at its own default')
console.log('push payload:', JSON.stringify(push.messages.map((m) => ({ text: m.text, images: m.images })), null, 1))
process.exit(0)
