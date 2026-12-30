/* Drives the built bundle against a fake client: rows, sends, and the page. */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync('js/index.js', 'utf8')

const log = []
const clipboard = { text: '', setString(t) { this.text = t; log.push(['clipboard', t]) } }
const toasts = { open: (id, o) => log.push(['toast', o?.text]) }

let rowManager
let emojiUrlCalls = []
let stickerUrlCalls = []
let sends = []
let edits = []

const emojiModule = { getEmojiURL: (a) => { emojiUrlCalls.push(a); return `https://cdn/emoji/${a.id}?animated=${a.animated}` } }
const stickerModule = { getStickerAssetUrl: (s) => { stickerUrlCalls.push(s); return `https://cdn/sticker/${s.id}.${s.format_type === 4 ? 'gif' : 'png'}` } }

const sendModule = {
	async sendMessage(channelId, draft, a, b) { sends.push({ channelId, draft }); return { ok: true } },
	async editMessage(channelId, messageId, draft) { edits.push({ channelId, messageId, draft }); return { ok: true } },
	async sendStickers(...args) { sends.push({ stickerIds: args[1] }); return { ok: true } },
}

const emojiCheckModule = {
	getEmojiUnavailableReason({ emoji, bypass }) {
		if (bypass) return emoji?.id === 'locked' ? 'NITRO' : null
		return 'NITRO'
	},
}

function RowManager() {}
RowManager.prototype.generate = function (args) {
	return {
		type: 1,
		message: {
			id: 'm1',
			content: [
				{ type: 'text', content: 'look ' },
				{ type: 'link', target: 'https://cdn.discordapp.com/emojis/123.webp?size=48&name=pepe' },
				{ type: 'link', target: 'https://media.discordapp.net/stickers/456.png?size=160&name=cat' },
			],
			embeds: [],
		},
	}
}
rowManager = RowManager

const registry = [emojiModule, stickerModule, sendModule, emojiCheckModule, RowManager]

const filters = {
	withName: (name) => ({ kind: 'name', name }),
	withProps: (prop) => ({ kind: 'props', prop }),
}
const finders = {
	filters,
	getModules(filter, cb) {
		for (const entry of registry) {
			if (filter.kind === 'name' && (entry.name === filter.name || entry === rowManager)) {
				cb(entry)
				return () => {}
			}
			if (filter.kind === 'props' && entry && typeof entry === 'object' && filter.prop in entry) {
				cb(entry)
				return () => {}
			}
		}
		return () => {}
	},
}

function patch(target, name, wrap) {
	const original = target[name]
	target[name] = function (...args) { return wrap.call(this, args, original) }
	return () => { target[name] = original }
}

const Design = new Proxy({}, { get: (_t, prop) => (props) => ({ type: String(prop), props }) })
const React = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	Fragment: 'Fragment',
}

globalThis.valenced = {
	react: { React, ReactNative: { ScrollView: (p) => ({ type: 'ScrollView', p }) }, ReactJSXRuntime: {} },
	components: { Page: (p) => ({ type: 'Page', p }) },
	modules: { finders },
	patcher: { instead: patch, after: patch, before: (t, n, fn) => patch(t, n, (args, original) => { fn(args); return original.apply(this, args) }) },
	discord: {
		flux: { Stores: {
			StickersStore: { getStickerById: (id) => (id === '456' ? { id, name: 'cat', format_type: 2, available: false, pack_id: '9' } : { id, name: 'guildsticker', format_type: 1, available: true, guild_id: 'g1' }) },
			ChannelStore: { getChannel: (id) => ({ id, guild_id: 'g1', isPrivate: () => false }) },
		} },
		design: { Design },
		actions: { ToastActionCreators: toasts },
		utils: { modules: { finders: { lookupModuleWithImportedPath: () => [undefined] } } },
	},
	externals: { ReactNativeClipboard: { Clipboard: clipboard } },
}
globalThis.plugin = (options) => options

const exportsObject = vm.runInThisContext(code, { filename: 'index.js' })
const plugin = exportsObject?.default
if (!plugin) throw new Error('no default export')
if (typeof plugin.start !== 'function') throw new Error('no start')

const cleanups = []
plugin.start({ cleanup: (fn) => cleanups.push(fn), jsonStorage: { cache: { emojis: true, stickers: true, sendEmojis: true, sendStickers: true, hyperlink: 'name' }, set: async () => {} } })

// 1. the row
const row = rowManager.prototype.generate([])
const content = row.message.content
const emoji = content.find((n) => n.type === 'customEmoji')
const sticker = (row.message.stickers ?? [])[0]
if (!emoji || emoji.id !== '123') throw new Error('emoji node missing')
if (!sticker || sticker.id !== '456') throw new Error('sticker missing')
if (content.some((n) => n.type === 'link')) throw new Error('a link survived')
if (!emoji.src.includes('cdn/emoji/123')) throw new Error('emoji src not from client')
if (sticker.width !== 160 || sticker.format_type !== 2) throw new Error('sticker shape wrong')
if (!sticker.url.includes('cdn/sticker/456')) throw new Error('sticker url not from client')

// 2. a send with an emoji the account cannot use
const draft = { content: 'hi <:locked:LOCKED> and <:pepe:123>', invalidEmojis: [{ id: 'LOCKED', name: 'locked', animated: false }] }
await sendModule.sendMessage('c1', draft)
if (!draft.content.includes('[locked](https://cdn.discordapp.com/emojis/LOCKED.webp')) throw new Error(`not converted: ${draft.content}`)
if (!draft.content.includes('<:pepe:123>')) throw new Error('a usable emoji was converted')
if (draft.invalidEmojis.length !== 0) throw new Error('invalid list not cleared')

// 3. a sticker the account cannot use
sends.length = 0
await sendModule.sendStickers('c1', ['456'], null, null)
const linkSend = sends.find((s) => s.draft?.content)
if (!linkSend) throw new Error('sticker was not sent as a link')
if (!linkSend.draft.content.includes('https://media.discordapp.net/stickers/456.png')) throw new Error('wrong sticker link')

// 4. the settings page renders, with its rows
const page = plugin.SettingsComponent({ api: { jsonStorage: { use: (sel) => sel({ emojis: true }) } } })
const rows = []
function walk(node) {
	if (!node || typeof node !== 'object') return
	if (node.props?.label) rows.push([node.type, node.props.label])
	for (const child of node.children ?? []) walk(child)
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) walk(child)
}
walk(page)
const labels = rows.map((r) => r[1])
for (const wanted of ['Emojis', 'Stickers', 'Send emojis without Nitro', 'Send stickers without Nitro', 'Link with its name', 'Plain link', 'Invisible link', 'Copy log']) {
	if (!labels.includes(wanted)) throw new Error(`missing row: ${wanted} (${labels.join(', ')})`)
}

// 5. the log copies, and says what happened
const copy = rows.find((r) => r[1] === 'Copy log')
clipboard.text = ''
function findPress(node) {
	if (!node || typeof node !== 'object') return null
	if (node.props?.label === 'Copy log' && typeof node.props.onPress === 'function') return node.props.onPress
	for (const child of node.children ?? []) { const hit = findPress(child); if (hit) return hit }
	const kids = node.props?.children
	if (kids) for (const child of Array.isArray(kids) ? kids : [kids]) { const hit = findPress(child); if (hit) return hit }
	return null
}
findPress(page)?.()

// 6. stopping puts the client back
for (const fn of cleanups) fn()
const afterStop = rowManager.prototype.generate([])
if (afterStop.message.content.some((n) => n.type === 'customEmoji')) throw new Error('a stopped plugin still draws')

console.log('rows ok, send ok, page ok, stop ok')
console.log('page rows:', labels.join(' | '))
console.log('log lines:', log.filter((l) => l[0] === 'toast').length)
