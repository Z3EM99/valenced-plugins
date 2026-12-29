import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule, lookupModules } from '@valenced/modules/finders'
import * as Finders from '@valenced/modules/finders'
import * as DiscordFinders from '@valenced/discord/utils/modules/finders'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { call, restoreDraft, setPanelNote } from './native'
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
let lastPush = ''
let pushPaused = false
let pushInFlight = false
let groupSkipLogged = false
let dmsBridgeWarned = false
let lastDmList = ''

// The conversation he picked from the panel's list. While it is set the bubble stays on it: a
// message somewhere else shows in the count, not by pulling the panel off the chat he chose.
let pinnedChannelId = ""
const counted = new Set<string>()

/**
 * Replies sent from the panel that Discord's store may not hold yet.
 *
 * The send resolves before the message is always in MessageStore, so the poll could push a chat
 * that does not contain it and the panel would look as if nothing was sent. Each entry is shown
 * until a message with the same text from him is in the store, or until a minute passes.
 */
const sentHere: { text: string; at: number }[] = []

/** Called once a send resolves: show it now, and make the next poll push even if nothing moved. */
export function rememberSent(text: string): void {
	sentHere.push({ text, at: Date.now() })
	while (sentHere.length > 5) sentHere.shift()
	lastPush = ''
	// He is looking at the chat he just wrote in, so nothing in it is unread: without this his own
	// message came back as an arrival and put a count on the bubble.
	clearUnread()
	void pushChatToNative().catch((error) => noteError('pushing after a send', error))
}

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

// The current user id, once the client has given it: it is the one test that decides whether a
// message is his, so an empty answer here makes his own messages look like the other person's.
let meId = ''
let meWarned = false

function currentUserId(): string {
	if (meId) return meId
	const userStore = store('UserStore')
	for (const read of [
		() => userStore?.getCurrentUser?.()?.id,
		() => userStore?.getCurrentUserId?.(),
		() => store('UserStore')?.getCurrentUser?.(null)?.id,
	]) {
		try {
			const id = read()
			if (typeof id === 'string' && id.length > 0) {
				meId = id
				log('the current user is known, so his own messages are told apart')
				return meId
			}
		} catch (error) {
			noteError('reading the current user', error)
		}
	}
	if (!meWarned) {
		meWarned = true
		log('the current user id is not reachable yet; the unread count stays at zero until it is')
	}
	return ''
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

/**
 * The DM holding the newest message, so the bubble follows the conversation that just moved.
 *
 * A DM this session never opened has no messages loaded, and its channel may not carry a last
 * message id either; the private channel sort order is still by recent activity, so its place in
 * that order is used when there is no stamp to compare. Without that, a message in an unopened DM
 * left the bubble on the old conversation until he opened the chat himself.
 */
function newestDm(): { id: string; messages: Any[]; stamp: string } | null {
	let best: { id: string; messages: Any[]; stamp: string; rank: number } | null = null
	const ids = dmIds().slice(0, DM_SCAN_LIMIT)
	for (let rank = 0; rank < ids.length; rank += 1) {
		const id = ids[rank]
		const channel = channelOf(id)
		// One-to-one DMs only for now: a group channel is skipped when the conversation is picked.
		// The group handling stays in place and comes back by removing this block.
		if (isGroup(channel, recipientsOf(channel))) {
			if (!groupSkipLogged) {
				groupSkipLogged = true
				log('group DMs are skipped: the bubble follows one-to-one DMs only')
			}
			continue
		}
		const messages = rawMessages(id)
		const stamp =
			newestMessageId(messages) ||
			(typeof channel?.lastMessageId === 'string' ? channel.lastMessageId : '')
		if (!best) {
			best = { id, messages, stamp, rank }
			continue
		}
		if (stamp && best.stamp) {
			if (newer(stamp, best.stamp)) best = { id, messages, stamp, rank }
			continue
		}
		if (stamp && !best.stamp) {
			best = { id, messages, stamp, rank }
			continue
		}
		if (!stamp && !best.stamp && rank < best.rank) best = { id, messages, stamp, rank }
	}
	return best ? { id: best.id, messages: best.messages, stamp: best.stamp } : null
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
 * A failure, said in words.
 *
 * Discord rejects with a plain object carrying a message, a code and a status; logging the object
 * itself printed "[object Object]" and told nobody why the send failed.
 */
function describeError(error: unknown): string {
	if (error === null || error === undefined) return 'no error given'
	if (typeof error === 'string') return error
	const e = error as Any
	const parts: string[] = []
	const message = e?.message ?? e?.body?.message ?? e?.error?.message ?? e?.reason
	const code = e?.code ?? e?.body?.code ?? e?.error?.code
	const status = e?.status ?? e?.statusCode ?? e?.body?.status ?? e?.httpStatus
	const retry = e?.retry_after ?? e?.body?.retry_after ?? e?.retryAfter
	if (message) parts.push(String(message))
	if (code !== undefined && code !== null) parts.push(`code ${String(code)}`)
	if (status !== undefined && status !== null) parts.push(`status ${String(status)}`)
	if (retry !== undefined && retry !== null) parts.push(`retry after ${String(retry)}s`)
	if (parts.length > 0) return parts.join(', ')
	try {
		return JSON.stringify(e).slice(0, 200)
	} catch {
		return String(error)
	}
}

/** One line per kind of failure per couple of minutes, so a repeating error cannot flood the log. */
const loggedOnce = new Map<string, number>()
function logOnce(key: string, message: string): void {
	const now = Date.now()
	const seen = loggedOnce.get(key) ?? 0
	if (now - seen < 120_000) return
	loggedOnce.set(key, now)
	log(message)
}

/**
 * A message's text with Discord's markup turned into something readable: mentions become names,
 * channel links become channel names, custom emoji become their shortcode.
 */
function readable(text: string, message?: Any): string {
	// The message carries the users it mentions, which is the reliable name for a token; the user
	// store answers second, and the bare id last, so a mention never shows as a raw token.
	const named = new Map<string, string>()
	const listed = Array.isArray(message?.mentions) ? message.mentions : []
	for (const user of listed) {
		const id = typeof user?.id === 'string' ? user.id : ''
		const name = user?.globalName ?? user?.username ?? ''
		if (id && typeof name === 'string' && name.length > 0) named.set(id, name)
	}
	return text
		.replace(/<@!?(\d+)>/g, (_match, id: string) => {
			const known = named.get(id)
			if (known) return `@${known}`
			const user = userOf(id)
			const name = user?.globalName ?? user?.username ?? ''
			return name ? `@${name}` : `@${id}`
		})
		.replace(/<#(\d+)>/g, (_match, id: string) => {
			const channel = channelOf(id)
			return channel?.name ? `#${channel.name}` : 'a channel'
		})
		.replace(/<@&(\d+)>/g, '@role')
		// A custom emoji is left exactly as Discord writes it: the panel's own renderer turns the
		// token into its picture and shows the shortcode only while that picture loads. Replacing it
		// with a placeholder here meant the picture could only be drawn when a url happened to be
		// beside it, and the first eight were the only ones carried.
		.replace(/\s+/g, ' ')
		.trim()
}


/**
 * A message written the same way however its emoji are spelled: a shortcode (:name:) and Discord's
 * token (<:name:id>) come out identical, so the copy shown while a send settles can be recognised
 * as the same message when Discord's echo arrives.
 */
function emojiSignature(text: string): string {
	return text
		.replace(/<(a?):([\w~]+):(\d+)>/g, (_match, _animated: string, name: string) => `:${name}:`)
		.replace(/:([\w~]+):/g, (_match, name: string) => `:${name}:`)
		.replace(/\s+/g, ' ')
		.trim()
}

/** The pictures a message carries: custom emoji, in the order they appear in the text. */
function emojiUrls(text: string): string[] {
	const urls: string[] = []
	for (const match of text.matchAll(/<(a?):([\w~]+):(\d+)>/g)) {
		urls.push(`https://cdn.discordapp.com/emojis/${match[3]}.${match[1] ? 'gif' : 'png'}`)
	}
	return urls
}

/**
 * The sticker pictures a message carries as links.
 *
 * A sticker link is how Fake Nitro sends and renders a sticker on an account without Nitro, so the
 * panel treats one as the sticker it is: the picture is drawn and the link is not left in the text.
 */
function stickerLinksIn(content: unknown): string[] {
	if (typeof content !== 'string' || content.length === 0) return []
	const urls: string[] = []
	const pattern = /https?:\/\/(?:media|cdn)\.discordapp\.(?:net|com)\/stickers\/(\d+)\.(png|gif|webp)/g
	for (const match of content.matchAll(pattern)) {
		const id = match[1]
		const format = match[2]
		if (id && format) urls.push(`https://cdn.discordapp.com/stickers/${id}.${format}?size=160`)
	}
	return urls
}

/** Attachments, stickers and embed pictures: everything the panel can draw as an image. */
function imageUrls(message: Any): string[] {
	const urls: string[] = []
	for (const url of stickerLinksIn(message?.content)) urls.push(url)
	const attachments = Array.isArray(message?.attachments) ? message.attachments : []
	for (const attachment of attachments) {
		const url = attachment?.proxy_url ?? attachment?.url ?? ''
		const type = String(attachment?.content_type ?? '')
		const name = String(attachment?.filename ?? '').toLowerCase()
		if (typeof url === 'string' && url && (type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/.test(name))) {
			urls.push(url)
		}
	}
	const stickers = Array.isArray(message?.sticker_items) ? message.sticker_items : []
	for (const sticker of stickers) {
		const id = sticker?.id
		const format = typeof sticker?.format_type === 'number' ? sticker.format_type : 1
		if (!id || format === 3) continue
		urls.push(`https://cdn.discordapp.com/stickers/${id}.${format === 4 ? 'gif' : 'png'}`)
	}
	const embeds = Array.isArray(message?.embeds) ? message.embeds : []
	for (const embed of embeds) {
		const url =
			embed?.image?.proxy_url ??
			embed?.image?.url ??
			embed?.thumbnail?.proxy_url ??
			embed?.thumbnail?.url ??
			''
		if (typeof url === 'string' && url) urls.push(url)
	}
	return urls
}

/** Message types that Discord draws as a system line, not as someone talking. */
const SYSTEM_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 46])

/** Types already described in the log, so one line per kind and not one per message. */
const describedTypes = new Set<number>()

/** Types that are an ordinary message: someone talking, a reply, a command. */
const ORDINARY_TYPES = new Set([0, 19, 20])

/**
 * Says what an unfamiliar message type actually holds, so a call entry that never rendered can be
 * read off the log instead of guessed at.
 */
function describeType(message: Any): void {
	const type = typeof message?.type === 'number' ? message.type : 0
	if (ORDINARY_TYPES.has(type) || SYSTEM_TYPES.has(type) || describedTypes.has(type)) return
	describedTypes.add(type)
	// No content here: the log is copied and shared, and what he types in a chat is not ours to
	// repeat. The type and who sent it are enough to know what did not render.
	log(
		`message type ${type} seen: ${message?.call ? 'a call' : 'not a call'}, ` +
			`author ${message?.author?.username ?? 'none'}`,
	)
}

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
	const content = typeof message?.content === 'string' ? readable(message.content, message) : ''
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
	const text =
		typeof message?.content === 'string'
			? readable(message.content, message)
					.replace(
						/https?:\/\/(?:media|cdn)\.discordapp\.(?:net|com)\/stickers\/\d+\.(?:png|gif|webp)(?:\?\S*)?/g,
						'',
					)
					.replace(/\s+/g, ' ')
					.trim()
			: ''
	if (text) return text
	// A sticker that came as a link has its picture drawn above this row: the row keeps its place
	// without the link written out as text.
	if (stickerLinksIn(message?.content).length > 0) return ' '
	if (Array.isArray(message?.attachments) && message.attachments.length > 0) return ' '
	if (message?.sticker_items || message?.stickerItems) return ' '
	if (Array.isArray(message?.embeds) && message.embeds.length > 0) return 'Sent a link'
	const mentioned = Array.isArray(message?.mentions)
		? message.mentions.some((user: Any) => user?.id === currentUserId())
		: false
	if (mentioned) return mine ? 'Mentioned someone' : 'Mentioned you'
	return ''
}

/** A group DM: Discord calls it type 3, and it is a private channel with more than one recipient. */
function isGroup(channel: Any | undefined, recipients: string[]): boolean {
	if (typeof channel?.type === 'number' && channel.type === 3) return true
	return recipients.length > 1
}

/** The members of a private channel, as ids. A group DM answers here; a one-to-one DM has one. */
function recipientsOf(channel: Any | undefined): string[] {
	const recipients = channel?.recipients
	if (!recipients) return []
	const list = Array.isArray(recipients) ? recipients : Object.values(recipients as Any)
	return list.filter((id: unknown) => typeof id === 'string' && id.length > 0) as string[]
}

/**
 * A user's picture at panel size, built from the fields the record carries.
 *
 * This used to ask the record for `getAvatarURL`, which the stores do not always answer with: when
 * it was missing the url came back empty, no picture was ever drawn, and the bubble sat there as a
 * blue disc with the placeholder on it. The id and the avatar hash are on the record itself, so the
 * url is built here instead, the same way the group icon already was.
 *
 * A user with no picture of their own gets nothing back rather than Discord's default avatar: that
 * one is the blurple logo, which is the same blue disc by another name. The native half draws their
 * initials instead.
 */
function avatarOf(user: Any | undefined): string {
	if (!user) return ''
	const id = typeof user.id === 'string' ? user.id : ''
	if (!id) return ''
	const hash = typeof user.avatar === 'string' ? user.avatar : ''
	if (!hash) return ''
	// His own picture is set by Custom Profile to an outside link, so this field is not always a
	// hash: a full url goes through exactly as it is, or it became avatars/<id>/https://...png and
	// 404ed, which is why his own picture never loaded.
	if (isLink(hash)) return hash
	const extension = hash.startsWith('a_') ? 'gif' : 'png'
	return `https://cdn.discordapp.com/avatars/${id}/${hash}.${extension}?size=128`
}

/** Whether a value the client treats as a hash is in fact a whole url. */
function isLink(value: string): boolean {
	return /^https?:\/\//i.test(value) || value.includes('://')
}

/** The name a group goes by: its own name if it has one, otherwise the members, him aside. */
function groupTitle(channel: Any | undefined, recipients: string[], me: string): string {
	const own = typeof channel?.name === 'string' ? channel.name.trim() : ''
	if (own) return own
	const names: string[] = []
	for (const id of recipients) {
		if (id === me) continue
		const user = userOf(id)
		const name = user?.globalName ?? user?.username ?? ''
		if (typeof name === 'string' && name.length > 0) names.push(name)
		if (names.length >= 3) break
	}
	if (names.length > 0) return names.join(', ')
	return 'Group'
}

/** The group's own icon, when it has one. Without it the members' pictures are composed instead. */
function groupIcon(channel: Any | undefined): string {
	const hash = typeof channel?.icon === 'string' ? channel.icon : ''
	const id = typeof channel?.id === 'string' ? channel.id : ''
	if (!hash || !id) return ''
	// A channel icon can be an outside link too, for the same reason an avatar can.
	if (isLink(hash)) return hash
	const extension = hash.startsWith('a_') ? 'gif' : 'png'
	return `https://cdn.discordapp.com/channel-icons/${id}/${hash}.${extension}?size=128`
}

function displayName(channel: Any | undefined, other: Any | undefined): string {
	const recipients = recipientsOf(channel)
	if (isGroup(channel, recipients)) return groupTitle(channel, recipients, currentUserId())
	const candidate = other?.globalName ?? other?.username ?? channel?.name ?? ''
	return typeof candidate === 'string' && candidate.length > 0 ? candidate : 'Direct message'
}

/**
 * Discord's own message events, so a message that arrives while Discord is in the background still
 * moves the unread count.
 *
 * A timer is not enough: React Native slows timers down while the app is not in front, which is
 * exactly when the count matters. The Flux dispatcher is part of Discord's JS runtime and fires
 * MESSAGE_CREATE there whether or not anything is on screen, so the poll stays only as a slow
 * safety net.
 */
export function subscribeToMessages(onMessage: () => void): () => void {
	let dispatcher: Any | undefined
	try {
		const direct = (Stores as unknown as Record<string, Any>).FluxDispatcher
		if (direct && typeof direct.subscribe === 'function') dispatcher = direct
	} catch (error) {
		noteError('FluxDispatcher', error)
	}
	if (!dispatcher) {
		try {
			for (const found of lookupModules(withProps('subscribe', 'dispatch')) as any) {
				const candidate = (Array.isArray(found) ? found[0] : found) as Any
				const target =
					candidate && typeof candidate.subscribe === 'function' ? candidate : candidate?.default
				if (target && typeof target.subscribe === 'function' && typeof target.dispatch === 'function') {
					dispatcher = target
					break
				}
			}
		} catch (error) {
			noteError('finding the dispatcher', error)
		}
	}
	if (!dispatcher) {
		log('no dispatcher found: only the timer carries the unread count')
		return () => {}
	}

	let lastCall = 0
	const handler = (event: Any) => {
		const type = typeof event?.type === 'string' ? event.type : ''
		if (!type.startsWith('MESSAGE_')) return
		if (type === 'MESSAGE_CREATE') log('a message arrived (event)')
		const now = Date.now()
		if (now - lastCall < 250) return
		lastCall = now
		try {
			onMessage()
		} catch (error) {
			noteError('handling a message event', error)
		}
	}

	// The dispatcher hands back a token and unsubscribes by that token, not by the name it was given.
	// Calling unsubscribe with the name left the handler in place, so every restart added another one.
	let token: unknown = null
	try {
		token = dispatcher.subscribe('CHAT_BUBBLES_MESSAGES', handler)
		log('listening to Discord message events (MESSAGE_CREATE, MESSAGE_UPDATE, MESSAGE_DELETE)')
	} catch (error) {
		noteError('subscribing to message events', error)
		return () => {}
	}
	return () => {
		try {
			if (token !== null && token !== undefined) {
				dispatcher?.unsubscribe(token)
			} else {
				dispatcher?.unsubscribe('CHAT_BUBBLES_MESSAGES')
			}
			log('stopped listening to Discord message events')
		} catch (error) {
			noteError('unsubscribing from message events', error)
		}
	}
}

let fetchedFor = ''
let fetching = false

/**
 * A conversation he pinned may never have been opened in Discord this session, so its store holds
 * nothing. This asks Discord itself for the history once, then lets the next push carry it.
 */
async function fetchHistory(id: string): Promise<void> {
	if (fetchedFor === id || fetching) return
	fetchedFor = id
	fetching = true
	let worked = false
	try {
		for (const name of ['fetchMessages', 'fetchMessageHistory', 'fetchMessagesFromChannel']) {
			let action: { target: Any; name: string } | undefined
			try {
				for (const found of lookupModules(withProps(name)) as any) {
					const candidate = (Array.isArray(found) ? found[0] : found) as Any
					const target = candidate?.[name] ? candidate : candidate?.default
					if (target && typeof target[name] === 'function') {
						action = { target, name }
						break
					}
				}
			} catch (error) {
				noteError(`looking for ${name}`, error)
			}
			if (!action) continue
			// Discord's own fetch has taken an id, an object and a bare limit over the years, so each
			// shape is tried and the store is read afterwards: whichever puts messages in it wins.
			const shapes: unknown[][] = [
				[id],
				[{ channelId: id, limit: 50 }],
				[id, undefined, 50],
			]
			for (const args of shapes) {
				try {
					await action.target[action.name](...args)
				} catch (error) {
					log(`${name}(${args.length} argument(s)) did not answer: ${describeError(error)}`)
					continue
				}
				// The store fills a moment after the promise resolves, so it is given a tick.
				for (let wait = 0; wait < 3; wait += 1) {
					if (rawMessages(id).length > 0) break
					await new Promise((resolve) => setTimeout(resolve, 120))
				}
				const after = rawMessages(id).length
				if (after > 0) {
					worked = true
					log(`fetched history through ${name}: ${after} messages`)
					lastPush = ''
					return
				}
			}
		}
		if (!worked) {
			logOnce(
				'no-fetch',
				'no history fetch action answered; a chat Discord has not loaded stays empty until it is opened in Discord',
			)
		}
	} catch (error) {
		log(`fetching history failed: ${describeError(error)}`)
	} finally {
		fetching = false
		// A miss is not final: the next tick may find the action, so it is asked again.
		if (!worked && fetchedFor === id) fetchedFor = ''
	}
}

/** He picked a conversation in the panel's list: stay on it until he picks another. */
export function pinChannel(id: string): void {
	if (id === pinnedChannelId) return
	pinnedChannelId = id
	lastPush = ''
	log(`pinned to the conversation he picked (${id.length} digits)`)
}

/** The chat he pinned, read the same way as the newest DM. */
function pinnedChat(): { id: string; messages: Any[]; stamp: string } | null {
	if (!pinnedChannelId) return null
	const channel = channelOf(pinnedChannelId)
	if (!channel) return null
	const messages = rawMessages(pinnedChannelId)
	const stamp =
		newestMessageId(messages) ||
		(typeof channel.lastMessageId === 'string' ? channel.lastMessageId : '')
	return { id: pinnedChannelId, messages, stamp }
}

/**
 * The DM list the panel offers: every one-to-one DM, newest activity first, with the picture, the
 * name and the unread count. Group channels are left out, the same as the picker itself.
 */
export async function pushDmsToNative(): Promise<void> {
	const me = currentUserId()
	const rows: { id: string; name: string; avatarUrl: string; unread: number; stamp: string }[] = []
	for (const id of dmIds().slice(0, 40)) {
		const channel = channelOf(id)
		const recipients = recipientsOf(channel)
		if (isGroup(channel, recipients)) continue
		const other = userOf(recipients[0] ?? '')
		const messages = rawMessages(id)
		const marker = readMarker(id)
		const incoming = messages.filter((message) => message?.author?.id !== me)
		const unread = marker ? incoming.filter((message) => newer(String(message.id), marker)).length : 0
		const stamp =
			newestMessageId(messages) ||
			(typeof channel?.lastMessageId === 'string' ? channel.lastMessageId : '')
		rows.push({
			id,
			name: displayName(channel, other),
			avatarUrl: avatarOf(other),
			unread: Math.min(unread, 99),
			stamp,
		})
	}
	rows.sort((a, b) => (newer(b.stamp, a.stamp) ? 1 : -1))
	// The list is polled every thirty seconds; it is only worth a bridge call when something moved.
	const listSignature = rows.map((row) => `${row.id}:${row.name}:${row.unread}:${row.avatarUrl}`).join('|')
	if (listSignature === lastDmList) return
	lastDmList = listSignature
	try {
		await call('setDms', [
			JSON.stringify(
				rows.map((row) => ({ id: row.id, name: row.name, avatarUrl: row.avatarUrl, unread: row.unread })),
			),
		])
		log(`DM list sent: ${rows.length} conversations`)
	} catch (error) {
		// A native half that does not know this call is not a reason to stop trying: say it once and
		// carry on, so the bubble keeps working on a build without the list.
		if (!dmsBridgeWarned) {
			dmsBridgeWarned = true
			log(`the DM list is not available on this build: ${String((error as Error)?.message ?? error)}`)
		}
	}
}

/**
 * The emoji the panel's picker offers.
 *
 * Discord's own recent ones first, then the custom emoji of the servers he is in, then a short set
 * of common unicode ones. That last part is always there, so the picker is never empty and the
 * button never does nothing. A custom emoji goes in as its `<:name:id>` token, which is what
 * Discord's own composer puts in the message, so it renders exactly as it would from Discord.
 */
const COMMON_EMOJI = [
	'\u{1F600}', '\u{1F602}', '\u{1F60D}', '\u{1F60E}', '\u{1F914}', '\u{1F44D}', '\u{1F44E}',
	'\u{1F44F}', '\u{1F64F}', '\u{1F525}', '\u{1F4AF}', '\u{2764}', '\u{1F494}', '\u{1F495}',
	'\u{1F60A}', '\u{1F642}', '\u{1F643}', '\u{1F970}', '\u{1F618}', '\u{1F617}', '\u{1F929}',
	'\u{1F973}', '\u{1F92F}', '\u{1F971}', '\u{1F634}', '\u{1F62D}', '\u{1F621}', '\u{1F620}',
	'\u{1F92C}', '\u{1F44C}', '\u{270C}', '\u{1F91E}', '\u{1F91D}', '\u{1F4AA}', '\u{1F440}',
	'\u{1F389}', '\u{2728}', '\u{1F4A5}', '\u{1F4A2}', '\u{1F4AD}', '\u{1F4A4}', '\u{1F44B}',
	'\u{1F64C}', '\u{1F91F}', '\u{1F4C5}', '\u{1F680}', '\u{1F47B}', '\u{1F480}', '\u{1F921}',
	'\u{1F916}', '\u{1F436}', '\u{1F431}', '\u{1F339}', '\u{1F48E}', '\u{1F3AF}', '\u{1F4AC}',
]

interface EmojiRow {
	char: string
	token: string
	name: string
	url: string
	/** The server the emoji belongs to, so the picker can group them; empty for a unicode one. */
	guild: string
	guildName: string
}

// A store that is not up yet when the plugin starts answers with nothing, so a list that came back
// with no custom emoji at all is asked for again a few times before it is taken as final.
let emojiTries = 0
let stickerTries = 0
let lastEmojiList = ''
let lastStickerList = ''
let emojiFetchTried = false
let emojiStoresLogged = false

/** The ids of the servers he is in, however this build answers for them. */
function guildIds(): string[] {
	const guilds = store('GuildStore')
	try {
		const ids = guilds?.getGuildIds?.()
		if (Array.isArray(ids) && ids.length > 0) return ids as string[]
	} catch (error) {
		noteError('getGuildIds', error)
	}
	try {
		const map = guilds?.getGuilds?.() ?? {}
		return Object.keys(map ?? {})
	} catch (error) {
		noteError('the guild map', error)
	}
	return []
}

/**
 * Every store that could be holding emoji, found by name and then by what it can do.
 *
 * The name alone was not enough: his build came back with the phone's own emoji and nothing from
 * his servers, which means the custom list was empty. The stores are collected by name first (and
 * those names are logged once, so one line says what this client calls them), then by the methods
 * an emoji store would have, which also catches one kept outside the store map.
 */
function emojiStores(): { label: string; store: Any }[] {
	const found: { label: string; store: Any }[] = []
	const seen = new Set<Any>()
	const add = (label: string, candidate: Any): void => {
		if (!candidate || typeof candidate !== 'object' || seen.has(candidate)) return
		seen.add(candidate)
		found.push({ label, store: candidate })
	}
	try {
		const names = Object.keys(Stores as unknown as Record<string, Any>).filter((name) => /emoji/i.test(name))
		if (!emojiStoresLogged) {
			emojiStoresLogged = true
			log(`emoji stores in this build: ${names.join(', ') || 'none by name'}`)
		}
		for (const name of names) {
			const candidate = store(name)
			if (candidate) add(name, candidate)
		}
	} catch (error) {
		noteError('listing the emoji stores', error)
	}
	for (const prop of ['getGuildEmojis', 'getCustomEmoji', 'getDisambiguatedEmojiContext']) {
		try {
			for (const hit of lookupModules(withProps(prop)) as any) {
				const candidate = (Array.isArray(hit) ? hit[0] : hit) as Any
				add(`a module with ${prop}`, candidate?.default ?? candidate)
			}
		} catch (error) {
			noteError(`looking for a module with ${prop}`, error)
		}
	}
	return found
}

// Server names, read once each: the picker shows them on its chips.
const guildNames = new Map<string, string>()

/** The name of a server, or a short stand-in when the client will not say. */
function guildNameOf(id: string): string {
	if (!id) return ''
	const known = guildNames.get(id)
	if (known) return known
	let name = ''
	try {
		name = store('GuildStore')?.getGuild?.(id)?.name ?? ''
	} catch (error) {
		noteError('reading a server name', error)
	}
	if (typeof name !== 'string' || name.length === 0) name = `Server ${id.slice(-4)}`
	guildNames.set(id, name)
	return name
}

/** One emoji record as a cell, or null when it is not one. */
function emojiRowOf(emoji: Any, fallbackGuild = ''): EmojiRow | null {
	const id = typeof emoji?.id === 'string' ? emoji.id : ''
	const name =
		typeof emoji?.name === 'string'
			? emoji.name
			: typeof emoji?.uniqueName === 'string'
				? emoji.uniqueName
				: ''
	if (!id || !name) return null
	const animated = Boolean(emoji?.animated)
	// The server is on the emoji record itself: his build carries nothing on the guild records, so
	// the grouping has to come from here.
	const guild =
		typeof emoji?.guild_id === 'string'
			? emoji.guild_id
			: typeof emoji?.guildId === 'string'
				? emoji.guildId
				: typeof emoji?.guild?.id === 'string'
					? emoji.guild.id
					: /^\d{5,}$/.test(fallbackGuild)
						? fallbackGuild
						: ''
	return {
		char: '',
		token: `<${animated ? 'a' : ''}:${name}:${id}>`,
		name,
		url: `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}?size=44`,
		guild,
		guildName: guildNameOf(guild),
	}
}

/**
 * The servers' own emoji, from every place this client keeps them.
 *
 * Discord's store keeps them per guild, the mobile client also hangs them on the guild record, and
 * either can be empty until the guild has been opened in the session. Every accessor is tried and
 * counted, and the first few records that could not be used are described, so one log answers this
 * instead of another round of guessing.
 */
function collectServerEmoji(): { rows: EmojiRow[]; notes: string[]; emptyGuilds: string[] } {
	const rows: EmojiRow[] = []
	const notes: string[] = []
	const seen = new Set<string>()
	let dropped = 0
	const take = (value: Any, fromGuild = ''): number => {
		if (!value || typeof value !== 'object') return 0
		const list = Array.isArray(value) ? value : Object.values(value as Any)
		let taken = 0
		for (const emoji of list) {
			const row = emojiRowOf(emoji as Any, fromGuild)
			if (!row) {
				dropped += 1
				if (dropped <= 3) {
					const record = emoji as Any
					notes.push(
						`a server emoji was not usable: id ${typeof record?.id}, name ${typeof record?.name}, ` +
							`keys ${Object.keys(record ?? {}).slice(0, 6).join('|')}`,
					)
				}
				continue
			}
			if (seen.has(row.token)) continue
			seen.add(row.token)
			rows.push(row)
			taken += 1
			if (rows.length >= 240) return taken
		}
		return taken
	}

	// 1. The guild record itself: the mobile client keeps each server's emoji on the guild. Every
	// server is read, not the first one that answers: stopping at the first eighty emoji is what left
	// him with a single server's set.
	const guilds = store('GuildStore')
	const ids = guildIds()
	const emptyGuilds: string[] = []
	let onGuilds = 0
	let serversWithEmoji = 0
	for (const guildId of ids.slice(0, 40)) {
		const before = rows.length
		try {
			const guild = guilds?.getGuild?.(guildId)
			onGuilds += take(guild?.emojis, guildId)
			onGuilds += take(guild?.emojis?.emojis, guildId)
		} catch (error) {
			noteError('reading a guild record', error)
		}
		const got = rows.length - before
		if (got > 0) serversWithEmoji += 1
		else emptyGuilds.push(guildId)
		if (rows.length >= 240) break
	}
	notes.push(
		`${ids.length} servers in the client, ${serversWithEmoji} of them with emoji on the guild ` +
			`record, ${onGuilds} emoji read`,
	)

	// 2. Discord's emoji store, by every name and method it goes by.
	for (const { label, store: emojiStore } of emojiStores()) {
		let fromThis = 0
		for (const method of ['getGuilds', 'getEmojiGuilds']) {
			try {
				const map = emojiStore?.[method]?.()
				if (!map || typeof map !== 'object') continue
				for (const [key, value] of Object.entries(map as Any)) {
					// A map keyed by server holds a list per server; a flat map holds one emoji per
					// key, and there the key is the emoji's own id and says nothing about a server.
					const guildKey = Array.isArray(value) ? String(key) : ''
					fromThis += take(value, guildKey)
					fromThis += take((value as Any)?.emojis, guildKey)
				}
			} catch (error) {
				noteError(`${label}.${method}`, error)
			}
		}
		for (const method of ['getGuildEmojis', 'getGuildEmojisForGuild']) {
			const fn = emojiStore?.[method]
			if (typeof fn !== 'function') continue
			for (const guildId of ids.slice(0, 40)) {
				try {
					fromThis += take(fn.call(emojiStore, guildId))
				} catch (error) {
					noteError(`${label}.${method}`, error)
				}
			}
		}
		for (const method of ['getCustomEmoji', 'getCustomEmojis']) {
			const fn = emojiStore?.[method]
			if (typeof fn !== 'function') continue
			try {
				fromThis += take(fn.call(emojiStore))
			} catch (error) {
				noteError(`${label}.${method}`, error)
			}
		}
		notes.push(`${label}: ${fromThis} emoji`)
		if (rows.length >= 240) break
	}

	return { rows: rows.slice(0, 240), notes, emptyGuilds }
}

/** Discord's own recent emoji, so the first row is the one he reaches for. */
function collectRecentEmoji(): EmojiRow[] {
	const rows: EmojiRow[] = []
	for (const { store: emojiStore } of emojiStores()) {
		try {
			const used = emojiStore?.getFrequentlyUsedEmojis?.() ?? []
			const list = Array.isArray(used) ? used : Object.values(used as Any)
			for (const emoji of list as Any[]) {
				const char = typeof emoji?.surrogates === 'string' ? emoji.surrogates : ''
				if (!char) continue
				rows.push({ char, token: char, name: String(emoji?.uniqueName ?? emoji?.name ?? ''), url: '', guild: '', guildName: '' })
				if (rows.length >= 24) return rows
			}
		} catch (error) {
			noteError('reading the recent emoji', error)
		}
	}
	return rows
}

/**
 * Discord's own HTTP layer, read the way the replies are sent: every shape this build might answer,
 * with the body unwrapped whether the client hands it back bare or inside {ok, status, body}.
 */
function restUnwrap(value: unknown): { ok: boolean; body: Any | null } {
	const wrapper = value as Any
	if (wrapper && typeof wrapper === 'object' && ('body' in wrapper || 'status' in wrapper)) {
		const ok = typeof wrapper.ok === 'boolean' ? wrapper.ok : Number(wrapper.status ?? 200) < 400
		return { ok, body: (wrapper.body ?? null) as Any | null }
	}
	return { ok: true, body: (value ?? null) as Any | null }
}

async function restGet(path: string): Promise<{ ok: boolean; body: Any | null }> {
	const client = restClient as Any | null
	if (!client) return { ok: false, body: null }
	const shapes: (() => unknown)[] = [
		() => client.get({ url: path }),
		() => client.get(path),
		() => client.get({ url: path, retries: 1 }),
	]
	for (const shape of shapes) {
		try {
			let result = shape()
			if (result && typeof (result as Promise<unknown>).then === 'function') {
				result = await (result as Promise<unknown>)
			}
			return restUnwrap(result)
		} catch (error) {
			// The next shape may be the one this build answers.
			continue
		}
	}
	logOnce(`rest-get${path}`, `the http layer would not answer a GET for ${path}`)
	return { ok: false, body: null }
}

// What was fetched is kept per server for the session: a second read of the same server is not a
// retry, it is noise, and the picker should cover every server he is in, not just the first.
const restEmojiByGuild = new Map<string, EmojiRow[]>()
const restEmojiRefused = new Set<string>()
let restStickerRows: StickerRow[] = []
let restStickersTried = false

/**
 * The servers' emoji straight from Discord, for the servers the client had nothing for.
 *
 * His build showed one server's emoji and not the rest, so this is asked per server: whichever ones
 * the client did not have are read over REST, a few at a time, and each answer is kept for the
 * session. A server that refuses is remembered too, so it is asked once and not on every retry.
 */
async function fetchServerEmojiOverRest(ids: string[]): Promise<EmojiRow[]> {
	if (!restClient) {
		log('the http layer is not up yet, so the server emoji wait for the next try')
		return []
	}
	const wanted = ids.filter((id) => id && !restEmojiByGuild.has(id) && !restEmojiRefused.has(id)).slice(0, 12)
	if (wanted.length === 0) return []
	const rows: EmojiRow[] = []
	let answered = 0
	for (const id of wanted) {
		const answer = await restGet(`/guilds/${id}/emojis`)
		if (!answer.ok) {
			restEmojiRefused.add(id)
			continue
		}
		if (!Array.isArray(answer.body)) {
			log('a server answered the emoji read with something that is not a list')
			restEmojiRefused.add(id)
			continue
		}
		answered += 1
		const fromThis: EmojiRow[] = []
		const seen = new Set<string>()
		for (const emoji of answer.body as Any[]) {
			const row = emojiRowOf(emoji, id)
			if (!row || seen.has(row.token)) continue
			seen.add(row.token)
			fromThis.push(row)
		}
		restEmojiByGuild.set(id, fromThis)
		rows.push(...fromThis)
	}
	log(
		`server emoji over REST: ${rows.length} from ${answered} of ${wanted.length} server(s) asked` +
			(restEmojiRefused.size > 0 ? `, ${restEmojiRefused.size} refused so far` : ''),
	)
	return rows
}

/**
 * Stickers straight from Discord: each server's own, then the packs it lists for everyone.
 *
 * The send action carries getSendMessageOptionsForStickers, so stickers are a real thing this build
 * can send; what was missing was any list to pick one from, because no store had them.
 */
async function fetchStickersOverRest(): Promise<StickerRow[]> {
	if (restStickersTried) return restStickerRows
	if (!restClient) {
		log('the http layer is not up yet, so stickers wait for the next try')
		return []
	}
	restStickersTried = true
	const rows: StickerRow[] = []
	const seen = new Set<string>()
	const add = (sticker: Any): void => {
		const id = typeof sticker?.id === 'string' ? sticker.id : ''
		if (!id || seen.has(id)) return
		seen.add(id)
		const format = typeof sticker?.format_type === 'number' ? sticker.format_type : 1
		rows.push({
			id,
			name: String(sticker?.name ?? ''),
			url: `https://cdn.discordapp.com/stickers/${id}.${format === 4 ? 'gif' : 'png'}?size=160`,
		})
	}

	let fromGuilds = 0
	for (const id of guildIds().slice(0, 8)) {
		const answer = await restGet(`/guilds/${id}/stickers`)
		if (!answer.ok || !Array.isArray(answer.body)) continue
		for (const sticker of answer.body as Any[]) add(sticker)
		fromGuilds += 1
		if (rows.length >= 60) break
	}

	let fromPacks = 0
	if (rows.length < 60) {
		const answer = await restGet('/sticker-packs')
		const body = answer.body as Any
		const packs = Array.isArray(body?.sticker_packs)
			? body.sticker_packs
			: Array.isArray(body)
				? body
				: []
		for (const pack of packs) {
			const list = Array.isArray((pack as Any)?.stickers) ? (pack as Any).stickers : []
			for (const sticker of list) add(sticker)
			if (rows.length >= 60) break
		}
		fromPacks = packs.length
	}

	restStickerRows = rows.slice(0, 60)
	log(
		`stickers over REST: ${restStickerRows.length} ` +
			`(${fromGuilds} server list(s), ${fromPacks} pack(s) read)`,
	)
	return restStickerRows
}

/** Asks Discord for each server's emoji once, for when nothing is cached yet. */
async function fetchServerEmoji(): Promise<number> {
	if (emojiFetchTried) return 0
	emojiFetchTried = true
	const ids = guildIds()
	if (ids.length === 0) {
		log('no servers to ask for emoji')
		return 0
	}
	let action: { target: Any; name: string } | undefined
	for (const name of ['fetchEmojiGuild', 'fetchGuildEmojis', 'fetchEmojis']) {
		try {
			for (const hit of lookupModules(withProps(name)) as any) {
				const candidate = (Array.isArray(hit) ? hit[0] : hit) as Any
				const target = candidate?.[name] ? candidate : candidate?.default
				if (target && typeof target[name] === 'function') {
					action = { target, name }
					break
				}
			}
		} catch (error) {
			noteError(`looking for ${name}`, error)
		}
		if (action) break
	}
	if (!action) {
		log('no emoji fetch action on this build; the servers emoji stay whatever the client already has')
		return 0
	}
	let answered = 0
	for (const id of ids.slice(0, 8)) {
		try {
			const result = action.target[action.name](id)
			if (result && typeof (result as Promise<unknown>).then === 'function') {
				await (result as Promise<unknown>)
			}
			answered += 1
		} catch (error) {
			log(`${action.name} for a server did not answer: ${describeError(error)}`)
		}
	}
	return answered
}

export async function pushEmojiToNative(): Promise<void> {
	const recent = collectRecentEmoji()
	let server = collectServerEmoji()
	// Every server the client had nothing for is asked for over REST, not only when the whole list is
	// empty: one server answering used to be enough to leave the others out.
	if (server.emptyGuilds.length > 0) {
		const overRest = await fetchServerEmojiOverRest(server.emptyGuilds)
		if (overRest.length > 0) {
			const seen = new Set(server.rows.map((row) => row.token))
			const merged = server.rows.slice()
			for (const row of overRest) {
				if (seen.has(row.token)) continue
				seen.add(row.token)
				merged.push(row)
			}
			server = { ...server, rows: merged, notes: [...server.notes, `${overRest.length} more over REST`] }
		}
	}
	if (server.rows.length === 0 && !emojiFetchTried) {
		// Still nothing at all: ask the client to fetch its own, then read the stores once more.
		const answered = await fetchServerEmoji()
		if (answered > 0) {
			log(`the client fetched emoji for ${answered} server(s); reading the stores again`)
			server = collectServerEmoji()
		}
	}
	const rows: EmojiRow[] = []
	const seen = new Set<string>()
	const add = (row: EmojiRow): void => {
		if (!row.token || seen.has(row.token)) return
		seen.add(row.token)
		rows.push(row)
	}
	for (const row of recent) add(row)
	for (const row of server.rows) add(row)
	for (const char of COMMON_EMOJI) add({ char, token: char, name: '', url: '', guild: '', guildName: '' })

	// One line per build, so the next log says where the custom emoji went without another guess.
	log(
		`emoji ready: ${recent.length} recent, ${server.rows.length} from his servers ` +
		`(${new Set(server.rows.map((row) => row.guild).filter((id) => id.length > 0)).size} servers), ` +
			`${COMMON_EMOJI.length} unicode`,
	)
	for (const note of server.notes) log(`  ${note}`)

	const body = JSON.stringify(rows)
	// The retries below ask again for a list the stores may not have had yet; when the answer is the
	// same one, it is not worth another bridge call or another rebuild of the grid on his data.
	if (body !== lastEmojiList) {
		try {
			await call('setEmojis', [body])
			lastEmojiList = body
			log(`emoji sent to the panel: ${rows.length}`)
		} catch (error) {
			noteError('sending the emoji list', error)
		}
	}
	if (emojiTries < 4 && (server.rows.length === 0 || server.emptyGuilds.length > 0)) {
		emojiTries += 1
		if (emojiTries === 1) {
			log(`${server.emptyGuilds.length} server(s) still had no emoji; they are asked again in a moment`)
		}
		setTimeout(() => void pushEmojiToNative(), 5000)
	}
}

interface StickerRow {
	id: string
	name: string
	url: string
}

/**
 * The stickers the panel's picker offers: the servers' own first, since those work for anyone in
 * the server, then the packs Discord lists for him. When nothing comes back the panel shows no
 * sticker section at all, rather than a control that cannot do anything.
 */
export async function pushStickersToNative(): Promise<void> {
	const rows: StickerRow[] = []
	const seen = new Set<string>()
	const add = (sticker: Any): void => {
		const id = typeof sticker?.id === 'string' ? sticker.id : ''
		if (!id || seen.has(id)) return
		seen.add(id)
		const format = typeof sticker?.format_type === 'number' ? sticker.format_type : 1
		rows.push({
			id,
			name: String(sticker?.name ?? ''),
			url: `https://cdn.discordapp.com/stickers/${id}.${format === 4 ? 'gif' : 'png'}?size=160`,
		})
	}

	try {
		const stickers = store('StickerStore')
		const guilds = stickers?.getGuilds?.() ?? {}
		for (const guildId of Object.keys(guilds ?? {}).slice(0, 24)) {
			const list = stickers?.getStickersByGuildId?.(guildId) ?? (guilds as Any)[guildId] ?? {}
			const values = Array.isArray(list) ? list : Object.values(list as Any)
			for (const sticker of values as Any[]) add(sticker)
			if (rows.length >= 40) break
		}
		const packs = stickers?.getPremiumPacks?.() ?? []
		for (const pack of Array.isArray(packs) ? packs : []) {
			const values = Array.isArray(pack?.stickers) ? pack.stickers : []
			for (const sticker of values) add(sticker)
			if (rows.length >= 60) break
		}
	} catch (error) {
		noteError('reading the stickers', error)
	}

	const body = JSON.stringify(rows)
	if (body !== lastStickerList) {
		try {
			await call('setStickers', [body])
			lastStickerList = body
			log(`stickers sent to the panel: ${rows.length}`)
		} catch (error) {
			noteError('sending the stickers', error)
		}
	}
	if (rows.length === 0) {
		// No store had them, so they come from Discord itself: the servers' own, then the packs.
		const overRest = await fetchStickersOverRest()
		if (overRest.length > 0) {
			for (const row of overRest) {
				if (seen.has(row.id)) continue
				seen.add(row.id)
				rows.push(row)
			}
		}
	}
	if (rows.length === 0 && stickerTries < 3) {
		stickerTries += 1
		if (stickerTries === 1) log('still no stickers; the stores are read again in a few seconds')
		setTimeout(() => void pushStickersToNative(), 6000)
	}
}

/** A line under the panel's field, so a sticker that did not go says why instead of vanishing. */
async function tellPanel(text: string): Promise<void> {
	try {
		await setPanelNote(text)
	} catch (error) {
		noteError('telling the panel', error)
	}
}

/**
 * A sticker tapped in the picker.
 *
 * Discord sends a sticker as a message whose payload carries `sticker_ids` and no text, so the
 * same send path the replies use is asked first for its sticker method and then, if this build
 * has none, for the ordinary send with the sticker in the payload.
 */
async function sendSticker(picked: string): Promise<void> {
	let id = picked
	let name = ''
	let url = ''
	try {
		const parsed = JSON.parse(picked) as Any
		if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string') {
			id = parsed.id
			name = typeof parsed.name === 'string' ? parsed.name : ''
			url = typeof parsed.url === 'string' ? parsed.url : ''
		}
	} catch {
		// An older native half hands back the bare id.
	}
	if (!id) return
	if (!channelId) {
		log('the sticker was dropped: no chat picked yet')
		void tellPanel('No chat is open yet, so the sticker was not sent.')
		return
	}
	// Valenced's own Fake Nitro is a port of Vencord's: it sends a locked sticker as a link and turns
	// a sticker link in a message back into the sticker for the client. A real sticker message is
	// what shows as its name on an account without Nitro, so the link is what goes out here and the
	// panel draws the picture it already has. Nothing of Fake Nitro's is copied or changed.
	const extension = url.includes('.gif') ? 'gif' : 'png'
	const label = name || 'sticker'
	const link =
		`https://media.discordapp.net/stickers/${id}.${extension}` +
		`?size=160&name=${encodeURIComponent(label)}&lossless=true`
	resolveSendPath()
	const sent = await deliverText(link, false)
	if (sent) {
		log('the sticker went out as a link, the way Fake Nitro sends and renders one')
		return
	}
	log('the sticker link was not taken by any send shape')
	void tellPanel('That sticker could not be sent.')
	return
}

export async function pushChatToNative(): Promise<void> {
	const started = Date.now()
	// How much of the chat the panel wants. The history fetch below needs it, so it is read here.
	const wanted = Math.min(100, Math.max(1, settings().messages))
	const newest = pinnedChat() ?? newestDm()
	if (newest && newest.messages.length < Math.min(20, wanted)) {
		// Discord puts the message it has just received into the store even for a DM whose history was
		// never loaded, so "the store is empty" almost never held and the panel stayed on that one
		// message: her complaint. Anything thinner than a screenful counts as not loaded and is asked
		// for once; the guard inside makes that once per channel.
		void fetchHistory(newest.id)
	}
	const picked = Date.now() - started
	if (picked > 400) log(`picking the chat took ${picked}ms`)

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
		const pickedChannel = channelOf(newest.id)
		const pickedRecipients = recipientsOf(pickedChannel)
		const other = userOf(pickedRecipients[0] ?? '')
		channelName = displayName(pickedChannel, other)
		if (isGroup(pickedChannel, pickedRecipients)) {
			log(`the picked conversation is a group: ${pickedRecipients.length} recipients`)
		}
		localMarker = ''
		fallbackUnread = 0
		lastLoggedUnread = -1
		log(`chat picked: ${channelName} (${channelId}), newest message ${newest.stamp || 'unknown'}`)
	}

	const channel = channelOf(channelId)
	const me = currentUserId()
	const recipients = recipientsOf(channel)
	const group = isGroup(channel, recipients)

	// A group has no single other person: its own icon stands for it, and without one the native
	// half composes the members' pictures. Either way the header follows the conversation picked.
	let avatarUrl = ''
	const memberAvatars: string[] = []
	if (group) {
		avatarUrl = groupIcon(channel)
		if (!avatarUrl) {
			// Every member, him included: this is the group's picture, not one sender's.
			for (const id of recipients) {
				const url = avatarOf(userOf(id))
				if (url) memberAvatars.push(url)
				if (memberAvatars.length >= 4) break
			}
			if (memberAvatars.length === 0) {
				const own = avatarOf(userOf(me))
				if (own) memberAvatars.push(own)
			}
		}
	} else {
		avatarUrl = avatarOf(userOf(recipients[0] ?? ''))
	}

	// His own picture as well, so his own messages carry one in the panel.
	const myAvatarUrl = avatarOf(userOf(me))

	const sorted = newest.messages
		.filter((message) => typeof message?.id === 'string')
		.sort((a, b) => (newer(String(b.id), String(a.id)) ? -1 : 1))

	// Anything sent from the panel that Discord has not stored yet is kept on screen.
	//
	// Discord hands back the emoji as a token (<:name:id>) while the panel may have sent a shortcode
	// or the same token, so a plain text comparison missed the echo and the message was drawn twice:
	// once from here and once from the store, one as the picture and one as its text. The comparison
	// is by emoji name now, and only against a message from around the time it was sent, so the same
	// emoji sent a minute ago cannot hide the one just sent.
	const unsent = sentHere
		.filter((sent) => Date.now() - sent.at < 60_000)
		.filter((sent) => {
			const wanted = emojiSignature(sent.text)
			return !sorted.some((message) => {
				if (typeof message?.content !== 'string') return false
				if (emojiSignature(message.content) !== wanted) return false
				const stamp = typeof message?.timestamp === 'string' ? Date.parse(message.timestamp) : NaN
				return !Number.isFinite(stamp) || stamp >= sent.at - 5_000
			})
		})
	// The whole conversation he asked for, up to a hundred messages.
	const recent = sorted.slice(-wanted)
	const incoming = sorted.filter((message) => message.author?.id !== me)

	// Each sender's own picture, looked up once per author and reused for their messages.
	const senderAvatars = new Map<string, string>()
	for (const message of recent) {
		const author = typeof message?.author?.id === 'string' ? message.author.id : ''
		if (!author || author === me || senderAvatars.has(author)) continue
		senderAvatars.set(author, avatarOf(userOf(author)))
		if (senderAvatars.size >= 12) break
	}

	// The read marker Discord keeps, or the last message seen here, whichever is further along.
	let marker = readMarker(channelId)
	if (localMarker && newer(localMarker, marker)) marker = localMarker

	let unread = 0
	if (!me) {
		// Without his id every message looks like somebody else's, so a count here would be a lie.
		unread = 0
		fallbackUnread = 0
	} else if (marker) {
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

	// The poll runs every few seconds and the chat mostly does not change. A push carries up to a
	// hundred messages, so an unchanged chat is not pushed at all: that keeps the bridge quiet and
	// the panel from rebuilding itself for nothing.
	const newestId = sorted.length > 0 ? String(sorted[sorted.length - 1].id ?? '') : ''
	const signature =
		`${channelId}|${channelName}|${avatarUrl}|${myAvatarUrl}|${memberAvatars.join(',')}|` +
		`${[...senderAvatars.values()].join(',')}|` +
		`${Math.min(unread, 99)}|${recent.length}|${newestId}|${unsent.map((sent) => sent.text).join('\u0002')}`
	if (signature === lastPush) {
		// One line when the pushes stop, one when they start again: not one every poll.
		if (!pushPaused) {
			pushPaused = true
			log(`pushes paused: the chat is unchanged (${recent.length} messages held)`)
		}
		return
	}
	if (pushPaused) {
		pushPaused = false
		log('pushes resumed: the chat changed')
	}
	// One push at a time. Two overlapping pushes queue behind each other on the bridge and every one
	// of them looks slow, which is what made the old three second guard fire on most ticks.
	if (pushInFlight) return
	pushInFlight = true
	lastPush = signature

	// The bridge must never hold the poll: if the native half does not answer, the loop carries on
	// and the log says so, instead of the panel freezing on whatever it was showing.
	const pushStarted = Date.now()
	try {
	await Promise.race([
		call('pushChat', [
		JSON.stringify({
			channelId,
			channelName,
			avatarUrl,
			myAvatarUrl,
			memberAvatars,
			newest: newestId,
			unread: Math.min(unread, 99),
			messages: recent
			.map((message) => {
				const mine = message.author?.id === me
				const type = typeof message.type === 'number' ? message.type : 0
				describeType(message)
				const system = SYSTEM_TYPES.has(type)
				let text = system ? systemLine(message) : bodyOf(message, mine)
				// Anything that is not an ordinary message and has nothing readable still gets a line, so
				// an entry can never vanish from the panel; the type in it is the clue for the next build.
				if (!text && !ORDINARY_TYPES.has(type)) text = `System message (type ${type})`
				return {
					author: message.author?.globalName ?? message.author?.username ?? '',
					avatarUrl: mine ? '' : (senderAvatars.get(String(message.author?.id ?? '')) ?? ''),
					text: text.slice(0, 300),
					mine,
					system,
					images: system ? [] : imageUrls(message).slice(0, 3),
					emojis: system
						? []
						: emojiUrls(typeof message.content === 'string' ? message.content : '').slice(0, 8),
				}
			})
			// A message with nothing readable at all is dropped rather than drawn as an empty row.
			.filter((message) => message.text.length > 0)
			// His own replies from here go last, so one sent a moment ago is in the list at once.
			.concat(
				unsent.map((sent) => ({
					author: 'You',
					avatarUrl: '',
					text: readable(sent.text).slice(0, 300),
					mine: true,
					system: false,
					images: [],
					emojis: emojiUrls(sent.text).slice(0, 8),
				})),
			),
		}),
		]),
		new Promise((resolve) =>
			setTimeout(() => {
				logOnce('push-timeout', 'the push did not come back in 10s; the poll carried on')
				resolve(null)
			}, 10_000),
		),
	])
	} finally {
		const took = Date.now() - pushStarted
		pushInFlight = false
		// A slow push is worth one line every couple of minutes, not one every tick.
		if (took > 1500) logOnce('push-slow', `the push took ${took}ms`)
	}
	log(
		`push sent: ${recent.length} messages, read and handover took ${Date.now() - started}ms`,
	)
}


/**
 * A fresh nonce for the message.
 *
 * Discord's own send wants one on the payload and throws "Cannot read property 'nonce' of
 * undefined" without it. It only has to be unique and snowflake-shaped, so it is built from the
 * clock plus noise: nineteen digits, the same shape Discord uses.
 */
function messageNonce(): string {
	const stamp = Date.now().toString()
	const noise = Math.floor(Math.random() * 1_000_000)
		.toString()
		.padStart(6, '0')
	return `${stamp}${noise}`
}

/** The first part of a function's own source, so the log can show its real signature. */
function signatureOf(method: (...args: any[]) => unknown): string {
	try {
		const text = Function.prototype.toString.call(method).replace(/\s+/g, ' ')
		return text.slice(0, 200)
	} catch (error) {
		return `unreadable: ${String(error)}`
	}
}

/** Takes a reply typed in the panel, if there is one, and sends it through Discord. */
/**
 * Sends a typed reply through whichever of Discord's own send shapes this build answers.
 *
 * Returns true only when one of them actually resolved. A shape that throws or rejects has sent
 * nothing, so the next one is tried instead of the reply being written off.
 */
async function deliverText(text: string, optimistic = true): Promise<boolean> {
	const module = sendModule
	if (module) {
		const channel = channelOf(channelId) ?? { id: channelId }
		const nonce = messageNonce()
		const payload = {
			content: text,
			nonce,
			ttl: false,
			tts: false,
			invalidEmojis: [],
			validNonShortcutEmojis: [],
		}
		const shapes: { label: string; method: string; args: any[] }[] = [
			{ label: '_sendMessage(channelId, message, {})', method: '_sendMessage', args: [channelId, payload, {}] },
			{ label: 'sendMessage(channelId, message, {})', method: 'sendMessage', args: [channelId, payload, {}] },
			{ label: 'sendMessage(channelId, message, {nonce})', method: 'sendMessage', args: [channelId, payload, { nonce }] },
			{
				label: 'sendMessage(channelId, message with a numeric nonce, {})',
				method: 'sendMessage',
				args: [channelId, { ...payload, nonce: Number(nonce) }, {}],
			},
			{ label: 'sendMessage(channelId, {content, nonce}, {})', method: 'sendMessage', args: [channelId, { content: text, nonce }, {}] },
			{ label: 'sendMessage(channel, message, {})', method: 'sendMessage', args: [channel, payload, {}] },
			{ label: 'sendMessage(channelId, message)', method: 'sendMessage', args: [channelId, payload] },
		]
		const seen = new Set<string>()
		for (const shape of shapes) {
			const fn = sendMethodOf(module, shape.method)
			if (!fn) continue
			if (!seen.has(shape.method)) {
				seen.add(shape.method)
				// The real signature, once per method, so the next log shows it instead of a guess.
				log(`${shape.method}: ${fn.method.length} declared argument(s), source: ${signatureOf(fn.method)}`)
			}
			try {
				// Called with the object the function was read from as its receiver: detached, Discord's own
				// code reads a property off undefined and the send dies inside its bundle.
				const result = fn.method.apply(fn.receiver, shape.args)
				if (result && typeof (result as Promise<unknown>).then === 'function') {
					await (result as Promise<unknown>)
				}
				log(`the reply went in through ${shape.label} (found at ${fn.label}, called with its own object as receiver)`)
				if (optimistic) rememberSent(text)
				return true
			} catch (error) {
				noteError(`${shape.label}`, error)
				log(`${shape.label} did not take the reply: ${describeError(error)}`)
			}
		}
		log('the message actions module gave no shape that took the reply')
	}

	// Discord's own REST layer: how a message really leaves the client.
	for (const candidate of restClient ? [{ label: 'the http layer', module: restClient }] : []) {
		for (const shape of REST_SHAPES) {
			try {
				const result = shape.call(candidate.module, channelId, text)
				if (result && typeof (result as Promise<unknown>).then === 'function') {
					await (result as Promise<unknown>)
				}
				log(`reply sent through REST (${candidate.label}, ${shape.label})`)
				if (optimistic) rememberSent(text)
				return true
			} catch (error) {
				noteError(`REST ${candidate.label} as ${shape.label}`, error)
			}
		}
	}

	return false
}

export async function flushPendingSend(): Promise<void> {
	// A sticker tapped in the picker goes on its own: it is a message of its own on Discord's side.
	try {
		const sticker = (await call<string | null>('takeSticker')) ?? null
		if (sticker) await sendSticker(sticker)
	} catch (error) {
		noteError('takeSticker', error)
	}

	let text: string | null = null
	try {
		text = (await call<string | null>('takeSend')) ?? null
	} catch (error) {
		noteError('takeSend', error)
		return
	}
	if (!text) return
	if (!channelId) {
		log(`the reply was dropped: no chat picked yet (${text.length} characters)`)
		return
	}
	log(`a reply is ready (${text.length} characters) for ${channelId}`)

	resolveSendPath()

	// Every shape is awaited, and a rejection falls through to the next one: the old code returned
	// as soon as a method did not throw, so a method that existed but refused the call ended the
	// search and the reply was gone with the field already cleared.
	const delivered = await deliverText(text)
	if (delivered) return
	log('the reply was dropped: nothing took it; the text goes back in the field')
	await tellPanel('Not sent. The message is back in the field.')
	try {
		await restoreDraft(text)
	} catch (error) {
		noteError('restoring the draft', error)
	}
}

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
	// The recipe from Valenced's own community plugin (split-large-messages): the message actions
	// module is the one carrying BOTH sendMessage and editMessage, and getModules hands it over when
	// it initialises. That plugin sends with actions.sendMessage(channelId, message, {}).
	try {
		getModules(withProps('sendMessage', 'editMessage'), (actions: Any) => {
			if (sendModule) return
			sendModule = actions
			log(
				`the message actions module arrived: sendMessage is a ${typeof actions?.sendMessage}, ` +
					`_sendMessage is a ${typeof actions?._sendMessage}`,
			)
			// It arrives after start, so the panel's warning is cleared here rather than at start.
			void call('setSendAvailable', [true]).catch((error: unknown) =>
				noteError('telling the panel sending is available', error),
			)
		})
	} catch (error) {
		noteError('waiting for the message actions module', error)
	}

	const carriers = allMatches(withProps('sendMessage'))
	log(`modules carrying sendMessage: ${carriers.length}`)
	for (const candidate of carriers) {
		const method = sendMethodOf(candidate)
		if (method) {
			sendModule = candidate
			log(`the send function came from ${method.label}`)
			break
		}
		describeModule('send candidate', candidate)
	}
	if (!sendModule) log('none of the candidates gave up a callable sendMessage')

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

	// The app's own HTTP helper: the same module the other plugins use to talk to Discord. Failing
	// that, any module that carries post or del, which is how a REST client looks from outside.
	const host = firstMatch(withProps('HTTP')) ?? firstMatch(withProps('HTTP', 'patch'))
	let client = host?.HTTP ?? (typeof (host as Any | undefined)?.post === 'function' ? host : undefined)
	if (!client || typeof client.post !== 'function') {
		for (const candidate of allMatches(withProps('post'))) {
			const post = (candidate as Any).post ?? (candidate as Any).default?.post
			if (typeof post === 'function') {
				client = candidate
				log('the http layer came from a module that carries post')
				break
			}
		}
	}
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

/**
 * Every module in the bundle that carries the named prop.
 *
 * lookupModules hands back a generator of [exports, id] pairs, not an array of modules: reading it
 * as an array is why the "module" that carried sendMessage turned out to be the generator itself,
 * with no sendMessage on it at all.
 */
function allMatches(filter: unknown): Any[] {
	const list: Any[] = []
	try {
		const found = lookupModules(filter as never) as unknown as Iterable<unknown>
		for (const entry of found) {
			const exports = Array.isArray(entry) ? (entry[0] as Any) : (entry as Any)
			if (exports) list.push(exports)
			if (list.length >= 8) break
		}
	} catch (error) {
		noteError('module scan', error)
	}
	return list
}

/**
 * The send function of one candidate module, however it is reachable: the plain property, the
 * default export, or a getter on the object or its prototype. Says which one worked.
 */
function sendMethodOf(
	module: Any,
	name = 'sendMessage',
): { label: string; method: (...args: any[]) => unknown; receiver: Any } | null {
	const candidates: { label: string; value: unknown; receiver: Any }[] = []
	const holders: { label: string; holder: Any }[] = [
		{ label: 'module', holder: module },
		{ label: 'module.default', holder: module?.default },
		{ label: 'module.MessageActions', holder: module?.MessageActions },
	]
	for (const { label, holder } of holders) {
		if (!holder) continue
		try {
			candidates.push({ label: `${label}.${name}`, value: holder[name], receiver: holder })
			const descriptor = Object.getOwnPropertyDescriptor(holder, name)
			if (descriptor?.get) {
				candidates.push({
					label: `the ${label} ${name} getter`,
					value: descriptor.get.call(holder),
					receiver: holder,
				})
			}
		} catch (error) {
			noteError(`reading ${label}.${name}`, error)
		}
	}
	// Then the prototype chain: a class method belongs to the instance, so the receiver is the module.
	let proto = (() => {
		try {
			return Object.getPrototypeOf(module ?? {})
		} catch {
			return null
		}
	})()
	let depth = 0
	while (proto && proto !== Object.prototype && depth < 3) {
		try {
			const names = Object.getOwnPropertyNames(proto)
				.filter((key) => typeof (proto as Any)[key] === 'function')
				.slice(0, 20)
			log(`prototype ${depth} of the send candidate carries: ${names.join(', ') || 'no methods'}`)
			const descriptor = Object.getOwnPropertyDescriptor(proto, name)
			if (descriptor?.get) {
				candidates.push({
					label: `the prototype ${depth} ${name} getter`,
					value: descriptor.get.call(module),
					receiver: module,
				})
			}
			const direct = (proto as Any)[name]
			if (typeof direct === 'function') {
				candidates.push({
					label: `the prototype ${depth} ${name} method`,
					value: direct,
					receiver: module,
				})
			}
		} catch (error) {
			noteError(`reading prototype ${depth}`, error)
		}
		proto = (() => {
			try {
				return Object.getPrototypeOf(proto)
			} catch {
				return null
			}
		})()
		depth += 1
	}
	for (const candidate of candidates) {
		if (typeof candidate.value === 'function') {
			return {
				label: candidate.label,
				method: candidate.value as (...args: any[]) => unknown,
				receiver: candidate.receiver,
			}
		}
	}
	return null
}

/**
 * One module by the path the app imports it under, which is how Discord's own code reaches it.
 *
 * The lookup is the synchronous one: the other imported-path finders are callback based and hand
 * back an unsubscribe function, so the old call here never returned a module at all.
 */
function byImportedPath(path: string): Any | null {
	try {
		const found = lookupModuleWithImportedPath(path) as unknown
		if (Array.isArray(found) && found.length > 0) return (found[0] as Any) ?? null
		return null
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
	// The panel is on screen and the store holds less of this chat than a screenful: ask for the rest
	// now rather than leave the panel on the one message Discord had cached.
	if (channelId && messages.length < 20) void fetchHistory(channelId)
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
