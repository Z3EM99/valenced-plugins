import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { call } from './native'
import { settings } from './store'

/**
 * The chat the bubble stands for, read from Discord's own stores.
 *
 * Every poll picks the DM with the newest message, so the bubble moves to the conversation that
 * just lit up instead of staying on whatever was newest when the plugin started. The unread count
 * comes from that DM's read marker, which Discord moves when he opens the chat; tapping the panel
 * also clears it locally, the way opening the chat would.
 *
 * Everything here is defensive: a store that answers with a different shape is logged and skipped
 * rather than thrown, so a Discord update shows up in the log as one line instead of breaking the
 * bubble.
 */

type Any = Record<string, any>

const DM_SCAN_LIMIT = 40

let channelId = ''
let channelName = ''
let localMarker = ''
let fallbackUnread = 0
let seededFor = ''
let lastLoggedUnread = -1
const counted = new Set<string>()

function store(name: string): Any | undefined {
	try {
		return (Stores as unknown as Record<string, Any>)[name]
	} catch {
		return undefined
	}
}

function dmIds(): string[] {
	const sort = store('PrivateChannelSortStore')
	try {
		const ids = sort?.getPrivateChannelIds?.()
		if (Array.isArray(ids) && ids.length > 0) return ids as string[]
	} catch (error) {
		noteError('getPrivateChannelIds', error)
	}

	const channels = store('ChannelStore')
	try {
		const ids = channels?.getDMChannelIds?.()
		if (Array.isArray(ids) && ids.length > 0) return ids as string[]
	} catch (error) {
		noteError('getDMChannelIds', error)
	}
	return []
}

function channelOf(id: string): Any | undefined {
	try {
		return store('ChannelStore')?.getChannel?.(id)
	} catch (error) {
		noteError('getChannel', error)
		return undefined
	}
}

function userOf(id: string): Any | undefined {
	try {
		return store('UserStore')?.getUser?.(id)
	} catch (error) {
		noteError('getUser', error)
		return undefined
	}
}

function currentUserId(): string {
	try {
		return store('UserStore')?.getCurrentUser?.()?.id ?? ''
	} catch {
		return ''
	}
}

function rawMessages(id: string): Any[] {
	const messages = store('MessageStore')
	if (!messages) return []

	let raw: any = null
	for (const method of ['getMessages', 'getRawMessages']) {
		try {
			if (typeof messages[method] === 'function') {
				raw = messages[method](id)
				if (raw) break
			}
		} catch (error) {
			noteError(method, error)
		}
	}
	if (!raw) return []

	try {
		if (typeof raw.toArray === 'function') return raw.toArray() as Any[]
		if (Array.isArray(raw)) return raw as Any[]
		if (typeof raw === 'object') return Object.values(raw) as Any[]
	} catch (error) {
		noteError('reading the message list', error)
	}
	return []
}

/** Message ids are snowflakes: longer is newer, same length compares as text. */
function newer(a: string, b: string): boolean {
	if (!b) return true
	if (a.length !== b.length) return a.length > b.length
	return a > b
}

function newestMessageId(messages: Any[]): string {
	let best = ''
	for (const message of messages) {
		const id = typeof message?.id === 'string' ? message.id : ''
		if (id && newer(id, best)) best = id
	}
	return best
}

/** The DM holding the newest message, so the bubble follows the conversation that just moved. */
function newestDm(): { id: string; messages: Any[] } | null {
	let best: { id: string; messages: Any[]; stamp: string } | null = null
	for (const id of dmIds().slice(0, DM_SCAN_LIMIT)) {
		const messages = rawMessages(id)
		// The channel carries its last message id even when this session never loaded that chat.
		const channel = channelOf(id)
		const stamp = newestMessageId(messages) || (typeof channel?.lastMessageId === 'string' ? channel.lastMessageId : '')
		if (!stamp) continue
		if (!best || newer(stamp, best.stamp)) best = { id, messages, stamp }
	}
	return best ? { id: best.id, messages: best.messages } : null
}

/** Where Discord says this chat was last read. */
function readMarker(id: string): string {
	try {
		const state = store('ReadStateStore')?.getReadState?.(id)
		const marker = state?.lastMessageId ?? state?.lastMessageIdSnowflake ?? ''
		return typeof marker === 'string' ? marker : ''
	} catch (error) {
		noteError('getReadState', error)
		return ''
	}
}

function displayName(channel: Any | undefined, other: Any | undefined): string {
	const candidate =
		other?.globalName ?? other?.username ?? channel?.name ?? channel?.recipients?.[0] ?? ''
	return typeof candidate === 'string' && candidate.length > 0 ? candidate : 'Direct message'
}

/** Builds the payload the native half draws, and hands it over. */
export async function pushChatToNative(): Promise<void> {
	const newest = newestDm()

	if (!newest) {
		if (channelId) {
			channelId = ''
			channelName = ''
			localMarker = ''
			fallbackUnread = 0
			log('no direct messages found; the bubble has no chat to hold')
		}
		await call('pushChat', [
			JSON.stringify({ channelId: '', channelName: '', avatarUrl: '', unread: 0, messages: [] }),
		])
		return
	}

	if (newest.id !== channelId) {
		channelId = newest.id
		const channel = channelOf(newest.id)
		const other = userOf(channel?.recipients?.[0] ?? '')
		channelName = displayName(channel, other)
		localMarker = ''
		fallbackUnread = 0
		lastLoggedUnread = -1
		log(`chat picked: ${channelName} (${channelId})`)
	}

	const channel = channelOf(channelId)
	const other = userOf(channel?.recipients?.[0] ?? '')
	const me = currentUserId()

	let avatarUrl = ''
	try {
		avatarUrl = other?.getAvatarURL?.(null, 128) ?? other?.getAvatarURL?.(undefined, 128) ?? ''
	} catch (error) {
		noteError('getAvatarURL', error)
	}
	if (typeof avatarUrl !== 'string') avatarUrl = ''

	const sorted = newest.messages
		.filter((message) => typeof message?.id === 'string')
		.sort((a, b) => (newer(String(b.id), String(a.id)) ? -1 : 1))
	const recent = sorted.slice(-Math.max(1, settings().messages))
	const incoming = sorted.filter((message) => message.author?.id !== me)

	// The read marker Discord keeps, or the last message seen here, whichever is further along.
	let marker = readMarker(channelId)
	if (localMarker && newer(localMarker, marker)) marker = localMarker

	let unread = 0
	if (marker) {
		unread = incoming.filter((message) => newer(String(message.id), marker)).length
	} else {
		if (seededFor !== channelId) {
			for (const message of incoming) counted.add(message.id)
			seededFor = channelId
		} else {
			for (const message of incoming) {
				if (counted.has(message.id)) continue
				counted.add(message.id)
				fallbackUnread += 1
			}
		}
		unread = fallbackUnread
	}

	if (unread !== lastLoggedUnread) {
		log(`unread ${unread} (marker ${marker || 'none'}, ${incoming.length} incoming messages)`)
		lastLoggedUnread = unread
	}

	await call('pushChat', [
		JSON.stringify({
			channelId,
			channelName,
			avatarUrl,
			unread: Math.min(unread, 99),
			messages: recent.map((message) => ({
				author: message.author?.globalName ?? message.author?.username ?? '',
				text: typeof message.content === 'string' ? message.content.slice(0, 300) : '',
				mine: message.author?.id === me,
			})),
		}),
	])
}

/** Takes a reply typed in the panel, if there is one, and sends it through Discord. */
export async function flushPendingSend(): Promise<void> {
	let text: string | null = null
	try {
		text = (await call<string | null>('takeSend')) ?? null
	} catch (error) {
		noteError('takeSend', error)
		return
	}
	if (!text || !channelId) return

	if (!sendFound) {
		sendFound = true
		const found = findSendModules()
		log(
			found.length > 0
				? `send modules found: ${found.map((entry) => entry.label).join(', ')}`
				: 'no sendMessage module found by any of the shapes tried',
		)
		for (const entry of found.slice(0, 2)) {
			try {
				log(`${entry.label} methods: ${Object.keys(entry.module).slice(0, 12).join(', ')}`)
			} catch {
				// Keys are not always enumerable.
			}
		}
	}

	const channel = channelOf(channelId) ?? { id: channelId }
	const candidates = findSendModules()

	for (const candidate of candidates) {
		for (const shape of SHAPES) {
			try {
				const result = shape.call(candidate.module, channel, text)
				if (result && typeof (result as Promise<unknown>).catch === 'function') {
					void (result as Promise<unknown>).catch((error: unknown) =>
						noteError(`the ${candidate.label} send rejected`, error),
					)
				}
				log(`reply sent through ${candidate.label} (${shape.label}, ${text.length} characters)`)
				return
			} catch (error) {
				noteError(`${candidate.label} as ${shape.label}`, error)
			}
		}
	}

	log('the reply was dropped: none of the send shapes took it')
}

let sendFound = false

interface SendCandidate {
	label: string
	module: Any
}

interface SendShape {
	label: string
	call: (this: Any, channel: Any, text: string) => unknown
}

const SHAPES: SendShape[] = [
	{
		label: 'channel, message, false, {}',
		call(channel, text) {
			return this.sendMessage(
				channel,
				{ content: text, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] },
				false,
				{},
			)
		},
	},
	{
		label: 'channel, message',
		call(channel, text) {
			return this.sendMessage(channel, { content: text })
		},
	},
	{
		label: 'channelId, message',
		call(channel, text) {
			return this.sendMessage(typeof channel === 'string' ? channel : channel.id, {
				content: text,
			})
		},
	},
	{
		label: 'channel, message, false',
		call(channel, text) {
			return this.sendMessage(channel, { content: text }, false)
		},
	},
]

/**
 * Every module that carries a sendMessage, found by the neighbours Discord keeps beside it. The
 * first one that answers without throwing is the one used, and its name goes in the log.
 */
function findSendModules(): SendCandidate[] {
	const out: SendCandidate[] = []
	const seen = new Set<unknown>()

	const filters: [string, unknown][] = [
		['sendMessage+receiveMessage', withProps('sendMessage', 'receiveMessage')],
		['sendMessage+deleteMessage', withProps('sendMessage', 'deleteMessage')],
		['sendMessage+editMessage', withProps('sendMessage', 'editMessage')],
		['sendMessage+sendBotMessage', withProps('sendMessage', 'sendBotMessage')],
		['sendMessage+sendClydeMessage', withProps('sendMessage', 'sendClydeMessage')],
		['sendMessage+sendGreetMessage', withProps('sendMessage', 'sendGreetMessage')],
	]

	for (const [label, filter] of filters) {
		try {
			const found = lookupModule(filter as never) as Any | undefined
			if (found && typeof found.sendMessage === 'function' && !seen.has(found)) {
				seen.add(found)
				out.push({ label, module: found })
			}
		} catch (error) {
			noteError(label, error)
		}
	}

	return out
}

/** The panel opening clears the count, the way opening the chat would. */
export function clearUnread(): void {
	const messages = rawMessages(channelId)
	const me = currentUserId()
	const marker = newestMessageId(messages.filter((message) => message.author?.id !== me))
	if (marker) localMarker = marker
	fallbackUnread = 0
	for (const message of messages) {
		if (typeof message?.id === 'string') counted.add(message.id)
	}
	lastLoggedUnread = -1
	log(`unread cleared (marker now ${localMarker || 'none'})`)
}
