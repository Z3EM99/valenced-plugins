import { Stores } from '@valenced/discord/flux'
import { lookupModule, lookupModules } from '@valenced/modules/finders'
import * as Finders from '@valenced/modules/finders'
import * as DiscordFinders from '@valenced/discord/utils/modules/finders'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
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

/**
 * A message's text with Discord's markup turned into something readable: mentions become names,
 * channel links become channel names, custom emoji become their shortcode.
 */
function readable(text: string): string {
	return text
		.replace(/<@!?(\d+)>/g, (_match, id: string) => {
			const user = userOf(id)
			return user?.globalName ?? user?.username ?? 'someone'
		})
		.replace(/<#(\d+)>/g, (_match, id: string) => {
			const channel = channelOf(id)
			return channel?.name ? `#${channel.name}` : 'a channel'
		})
		.replace(/<@&(\d+)>/g, '@role')
		.replace(/<a?:([\w~]+):\d+>/g, ':$1:')
		.replace(/\s+/g, ' ')
		.trim()
}

/** Message types that Discord draws as a system line, not as someone talking. */
const SYSTEM_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 46])

/** A call entry: Discord keeps the participants and the end stamp on the message itself. */
function callLine(message: Any): string {
	const call = message?.call
	if (!call || typeof call !== 'object') return 'Call'
	const participants = Array.isArray(call.participants) ? call.participants : null
	if (participants && participants.length === 0) return 'Missed call'
	if (call.ended_timestamp) return 'Call ended'
	return 'Call started'
}

/**
 * One readable line for a system entry. These have no author and often no content, which is why
 * they used to reach the panel as an empty bubble.
 */
function systemLine(message: Any): string {
	const type = typeof message?.type === 'number' ? message.type : 0
	const author = message?.author?.globalName ?? message?.author?.username ?? ''
	const target = message?.mentions?.[0]?.globalName ?? message?.mentions?.[0]?.username ?? ''
	const content = typeof message?.content === 'string' ? readable(message.content) : ''
	switch (type) {
		case 1:
			return target ? `${author || 'Someone'} added ${target}` : 'Someone was added to the group'
		case 2:
			return target ? `${author || 'Someone'} removed ${target}` : 'Someone left the group'
		case 3:
			return callLine(message)
		case 4:
			return content ? `The group's name was changed to ${content}` : "The group's name was changed"
		case 5:
			return 'The group icon was changed'
		case 6:
			return 'A message was pinned'
		case 7:
			return author ? `${author} joined the group` : 'Someone joined the group'
		case 8:
			return author ? `${author} left the group` : 'Someone left the group'
		default:
			return content || 'System message'
	}
}

/** What a message with no text still carries, so it never reaches the panel as a blank row. */
function bodyOf(message: Any, mine: boolean): string {
	const text = typeof message?.content === 'string' ? readable(message.content) : ''
	if (text) return text
	if (Array.isArray(message?.attachments) && message.attachments.length > 0) return 'Sent an attachment'
	if (Array.isArray(message?.embeds) && message.embeds.length > 0) return 'Sent a link'
	if (message?.sticker_items || message?.stickerItems) return 'Sent a sticker'
	const mentioned = Array.isArray(message?.mentions)
		? message.mentions.some((user: Any) => user?.id === currentUserId())
		: false
	if (mentioned) return mine ? 'Mentioned someone' : 'Mentioned you'
	return ''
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
		log('chat picked')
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
	// The whole conversation he asked for, up to a hundred messages.
	const wanted = Math.min(100, Math.max(1, settings().messages))
	const recent = sorted.slice(-wanted)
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
		log(`unread ${unread}`)
		lastLoggedUnread = unread
	}

	await call('pushChat', [
		JSON.stringify({
			channelId,
			channelName,
			avatarUrl,
			unread: Math.min(unread, 99),
			messages: recent
			.map((message) => {
				const mine = message.author?.id === me
				const type = typeof message.type === 'number' ? message.type : 0
				const system = SYSTEM_TYPES.has(type)
				const text = system ? systemLine(message) : bodyOf(message, mine)
				return {
					author: message.author?.globalName ?? message.author?.username ?? '',
					text: text.slice(0, 300),
					mine,
					system,
				}
			})
			// A message with nothing readable at all is dropped rather than drawn as an empty row.
			.filter((message) => message.text.length > 0),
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

	resolveSendPath()
	if (!diagnosed) {
		diagnosed = true
		log(
			`send path: action ${sendModule ? 'yes' : 'no'}, http ${restClient ? 'yes' : 'no'}`,
		)
	}

	for (const candidate of sendModule ? [{ label: 'the send action', module: sendModule }] : []) {
		for (const shape of ACTION_SHAPES) {
			try {
				const result = shape.call(candidate.module, channelId, text)
				if (result && typeof (result as Promise<unknown>).catch === 'function') {
					void (result as Promise<unknown>).catch((error: unknown) =>
						noteError(`the ${candidate.label} send rejected`, error),
					)
				}
				log(`reply sent through ${candidate.label} (${shape.label})`)
				return
			} catch (error) {
				noteError(`${candidate.label} as ${shape.label}`, error)
			}
		}
	}

	// Discord's own REST layer: how a message really leaves the client.
	for (const candidate of restClient ? [{ label: 'the http layer', module: restClient }] : []) {
		for (const shape of REST_SHAPES) {
			try {
				const result = shape.call(candidate.module, channelId, text)
				if (result && typeof (result as Promise<unknown>).catch === 'function') {
					void (result as Promise<unknown>).catch((error: unknown) =>
						noteError(`the REST send on ${candidate.label} rejected`, error),
					)
				}
				log(`reply sent through REST (${candidate.label}, ${shape.label})`)
				return
			} catch (error) {
				noteError(`REST ${candidate.label} as ${shape.label}`, error)
			}
		}
	}

	log('the reply was dropped: no action module and no REST module took it')
}

let diagnosed = false

/**
 * The send path, resolved once while the plugin starts.
 *
 * Valenced's finders answer during the plugin's start, when Discord's modules are being handed out;
 * asking them later, from a timer, came back empty on his build. So the modules are looked up once
 * at start and kept.
 */
let sendModule: Any | null = null
let restClient: Any | null = null
let messagesUrl: ((channelId: string) => string) | null = null
let pathResolved = false

/**
 * One match from Discord's registry.
 *
 * lookupModule answers with an array of matches, so the module is the first entry: reading the
 * array as if it were the module is why the send path looked missing on his build. This is the
 * same call the working plugins make.
 */
function firstMatch(filter: unknown): Any | undefined {
	try {
		const found = lookupModule(filter as never) as unknown
		const list = Array.isArray(found) ? found : [found]
		return (list[0] as Any | undefined) ?? undefined
	} catch (error) {
		noteError('module lookup', error)
		return undefined
	}
}

export function resolveSendPath(): void {
	if (pathResolved) return
	pathResolved = true

	// What the plugin surface actually offers, so one log line lists it instead of one guess at a
	// time. The app's action exports are a dead end (they carry only sheets, alerts and toasts).
	log(`the finders offer: ${Object.keys(Finders).join(', ')}`)
	log(`the discord finders offer: ${Object.keys(DiscordFinders).join(', ')}`)

	// Every module in the bundle that carries a send, not just the first match.
	const carriers = allMatches(withProps('sendMessage'))
	log(`modules carrying sendMessage: ${carriers.length}`)
	for (const candidate of carriers.slice(0, 4)) describeModule('send candidate', candidate)
	if (carriers.length > 0) {
		sendModule = carriers[0]
		log('using the first module that carries sendMessage')
	}

	// Discord's own message module, by the path its code imports it under: the same entry point its
	// notification reply ends up calling.
	if (!sendModule) {
		for (const path of MESSAGE_PATHS) {
			const found = byImportedPath(path)
			if (!found) {
				log(`module path ${path}: not found`)
				continue
			}
			describeModule(`module at ${path}`, found)
			if (typeof (found as Any).sendMessage === 'function') {
				sendModule = found
				log(`using the module at ${path} for sendMessage`)
				break
			}
			const nested = (found as Any).default ?? (found as Any).MessageActions
			if (nested && typeof (nested as Any).sendMessage === 'function') {
				sendModule = nested
				log(`using ${path}.default for sendMessage`)
				break
			}
		}
	}

	// Then one prop at a time: a two-prop filter needs both on the same module, and his build may
	// keep sendMessage apart from receiveMessage.
	if (!sendModule) {
		for (const prop of ['sendMessage', 'receiveMessage', 'sendBotMessage']) {
			const candidate = firstMatch(withProps(prop))
			if (candidate && typeof candidate.sendMessage === 'function') {
				sendModule = candidate
				log(`using a module carrying ${prop} for sendMessage`)
				break
			}
		}
	}

	// The app's own HTTP helper: the same module the other plugins use to talk to Discord.
	const host = firstMatch(withProps('HTTP')) ?? firstMatch(withProps('HTTP', 'patch'))
	const client = host?.HTTP ?? (typeof (host as Any | undefined)?.post === 'function' ? host : undefined)
	if (client && typeof client.post === 'function') restClient = client

	// And the app's own URL builder for a channel's messages, when this build has one.
	const endpoints = firstMatch(withProps('Endpoints'))
	const build = endpoints?.Endpoints?.MESSAGES ?? endpoints?.MESSAGES
	if (typeof build === 'function') messagesUrl = build as (channelId: string) => string

	log(
		`at start: send action ${sendModule ? 'found' : 'not found'}, http layer ${restClient ? 'found' : 'not found'}, ` +
			`endpoints ${messagesUrl ? 'found' : 'not found'}`,
	)
	describeModule('send action', sendModule)
	describeModule('http layer', restClient)
}

/** Every module in the bundle that carries the named prop, not just the first. */
function allMatches(filter: unknown): Any[] {
	try {
		const found = lookupModules(filter as never) as unknown
		if (Array.isArray(found)) return found.filter(Boolean) as Any[]
		return found ? [found as Any] : []
	} catch (error) {
		noteError('module scan', error)
		return []
	}
}

/** One module by the path the app imports it under, which is how Discord's own code reaches it. */
function byImportedPath(path: string): Any | null {
	try {
		const found = getModuleWithImportedPath(path as never) as unknown
		return (found as Any) ?? null
	} catch (error) {
		noteError(`module path ${path}`, error)
		return null
	}
}

/** The module paths Discord's own send goes through, including the one its notification reply uses. */
const MESSAGE_PATHS = [
	'modules/messages/MessageActions',
	'modules/messages/MessageActions.tsx',
	'modules/messages/MessageActionCreators',
	'modules/messages/MessageActionsNative',
	'modules/notifications/NotificationReply',
	'modules/notifications/NotificationActionCreators',
	'modules/messages/sendMessage',
]

/** The method names a module carries, so one log line says whether the action is really there. */
function describeModule(label: string, module: Any | null): void {
	if (!module) return
	try {
		const names = Object.keys(module)
			.filter((key) => typeof (module as Any)[key] === 'function')
			.slice(0, 24)
		log(`${label} carries: ${names.join(', ')}`)
	} catch (error) {
		noteError(`reading the ${label}`, error)
	}
}

/** True when there is any route a reply could take. The panel shows a warning when there is not. */
export function canSend(): boolean {
	return Boolean(sendModule || restClient)
}

interface Candidate {
	label: string
	module: Any
}

interface SendShape {
	label: string
	call: (module: Any, channelId: string, text: string) => unknown
}

const ACTION_SHAPES: SendShape[] = [
	{
		label: 'channel, message, false, {}',
		call(module, channelId, text) {
			return module.sendMessage(
				channelOf(channelId) ?? { id: channelId },
				{ content: text, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] },
				false,
				{},
			)
		},
	},
	{
		label: 'channelId, message',
		call(module, channelId, text) {
			return module.sendMessage(channelId, { content: text })
		},
	},
]

const REST_SHAPES: SendShape[] = [
	{
		label: 'post({url, body})',
		call(module, channelId, text) {
			const url = messagesUrl ? messagesUrl(channelId) : `/channels/${channelId}/messages`
			return module.post({ url, body: { content: text } })
		},
	},
	{
		label: 'post(url, body)',
		call(module, channelId, text) {
			const url = messagesUrl ? messagesUrl(channelId) : `/channels/${channelId}/messages`
			return module.post(url, { content: text })
		},
	},
	{
		label: 'post({url, body, retries})',
		call(module, channelId, text) {
			const url = messagesUrl ? messagesUrl(channelId) : `/channels/${channelId}/messages`
			return module.post({ url, body: { content: text }, retries: 2 })
		},
	},
]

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
	log('unread cleared')
}
