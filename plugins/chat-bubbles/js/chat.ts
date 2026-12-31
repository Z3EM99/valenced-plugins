import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule, lookupModules } from '@valenced/modules/finders'
import * as Finders from '@valenced/modules/finders'
import * as DiscordFinders from '@valenced/discord/utils/modules/finders'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import type { Drawn } from './expressions'
import {
	draw,
	emojiPicture,
	emojiSendLink,
	stickerPicture,
	stickerSendLink,
	signatureText,
	stickerPictures,
} from './expressions'
import type { PickerItem } from './expressions'
import { log, noteError } from './log'
import { call, restoreDraft, setPanelNote, takeExpression } from './native'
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
let lastLoggedUnread = -1
let lastUnreadSource = ''
let lastPush = ''
let lastQuick = ''
let pushPaused = false
let pushInFlight = false
let groupSkipLogged = false
let dmsBridgeWarned = false
let lastDmList = ''

// The conversation he picked from the panel's list. While it is set the bubble stays on it: a
// message somewhere else shows in the count, not by pulling the panel off the chat he chose.
let pinnedChannelId = ""

/**
 * Replies sent from the panel that Discord's store may not hold yet.
 *
 * The send resolves before the message is always in MessageStore, so the poll could push a chat
 * that does not contain it and the panel would look as if nothing was sent. Each entry is shown
 * until a message with the same text from him is in the store, or until a minute passes.
 */
const sentHere: {
	text: string
	at: number
	/** The id the client gave the message back with, when it gave one: the exact echo match. */
	id: string
	/** The newest message the store held at send time: anything newer is this send's echo. */
	after: string
	sticker?: string
	/** The stickers and emoji this message carries, by id: how the echo is recognised. */
	stickers: string[]
	emojis: string[]
}[] = []

/** The id the last sticker send resolved with, so its row is matched by id and not by guessing. */
let lastStickerSendId = ''

/** The ids of the stickers a piece of text points at, in any of the link shapes. */
function stickerIdsInText(text: string): string[] {
	const ids: string[] = []
	const pattern = /\/stickers\/(\d+)/g
	let match: RegExpExecArray | null
	while ((match = pattern.exec(text)) !== null) ids.push(match[1])
	return ids
}

/** The ids of the custom emoji a piece of text carries, however it is written. */
function emojiIdsInText(text: string): string[] {
	const ids: string[] = []
	const pattern = /\/emojis\/(\d+)|<(?:a?):[\w~]+:(\d+)>/g
	let match: RegExpExecArray | null
	while ((match = pattern.exec(text)) !== null) ids.push(match[1] ?? match[2])
	return ids
}

/** The id the client handed back for a send, or an empty string. */
function sentIdOf(result: unknown): string {
	try {
		const value: any = result
		if (value && typeof value === 'object') {
			if (typeof value.id === 'string') return value.id
			const inner = value.message ?? value.body ?? value
			if (typeof inner?.id === 'string') return inner.id
		}
	} catch (error) {
		noteError('reading the sent message id', error)
	}
	return ''
}

/**
 * Whether a store message came after this send, so it can be that send's echo.
 *
 * The chat's own order answers it: newer than the newest message held when the send went is the
 * echo, and the two clocks never have to agree. Only when there was nothing to compare against does
 * the timestamp decide.
 */
function sentAfter(message: Any, sent: { after: string; at: number }): boolean {
	const id = typeof message?.id === 'string' ? message.id : ''
	if (sent.after && id) return newer(id, sent.after)
	return aroundSendTime(message, sent.at)
}

/**
 * Whether this message is the echo of something sent at `at`.
 *
 * The same sticker sent an hour ago must not hide the one just sent, so a message without a stamp
 * never counts as the echo.
 */
function aroundSendTime(message: Any, at: number): boolean {
	const stamp = typeof message?.timestamp === 'string' ? Date.parse(message.timestamp) : NaN
	return Number.isFinite(stamp) && stamp >= at - 5000
}

/** The sticker id inside a picture url, or an empty string. */
function stickerIdFromUrl(url: string): string {
	const match = /\/stickers\/(\d+)/.exec(url)
	return match ? match[1] : ''
}

/** Called once a send resolves: show it now, and make the next poll push even if nothing moved. */
/**
 * The stickers a message carries, whichever shape the store hands them over in.
 *
 * A message's stickers arrive as an array on the API and as a collection on this client, and a
 * collection is not an array: reading only arrays is how a message that is only a sticker reached
 * the panel with nothing to draw and stood there as a blank row.
 */
function stickersOf(message: Any): Any[] {
	const items = message?.stickerItems ?? message?.sticker_items
	const list = toList(items)
	const single = message?.sticker
	if (single && typeof single === 'object' && list.length === 0) list.push(single)
	return list
}

function stickerIdsOf(message: Any): string[] {
	const out: string[] = []
	for (const item of stickersOf(message)) {
		const id = String(item?.id ?? '')
		if (id) out.push(id)
	}
	return out
}

export function rememberSent(text: string, sticker?: string, id?: string): void {
	sentHere.push({
		text,
		at: Date.now(),
		id: id ?? '',
		// The chat's own order, not the phone's clock: a message newer than the newest one held now
		// is the echo of this send even when the two clocks disagree.
		after: newestMessageId(rawMessages(channelId)),
		sticker,
		stickers: sticker ? [sticker] : stickerIdsInText(text),
		emojis: emojiIdsInText(text),
	})
	while (sentHere.length > 5) sentHere.shift()
	lastPush = ''
	lastQuick = ''
	// A send is a reason to look at the conversations again rather than trust the last scan.
	dmPickCache = null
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

/**
 * The pick from the last scan, kept for a few seconds.
 *
 * Choosing the DM means reading the message list of up to forty conversations, and that used to
 * happen on every chat tick - every three seconds, on Discord's own script thread. A new message
 * still moves the bubble at once, because a message event runs a tick and a send clears this.
 */
let dmPickCache: { id: string; messages: Any[]; stamp: string } | null = null
let dmPickAt = 0
const DM_PICK_MS = 8000

function newestDmSoon(): { id: string; messages: Any[]; stamp: string } | null {
	if (dmPickCache && Date.now() - dmPickAt < DM_PICK_MS) return dmPickCache
	dmPickCache = newestDm()
	dmPickAt = Date.now()
	return dmPickCache
}

/**
 * Where Discord says this chat was last read: `ReadStateStore.getReadState(channelId).lastMessageId`.
 *
 * Everything newer than that id is unread and nothing else is. A chat he has read has the marker on
 * its newest message, so the count comes out as zero without this plugin remembering anything.
 */
function readMarker(id: string): string {
	try {
		const readState = store('ReadStateStore')
		if (!readState) {
			if (!readStateMissingLogged) {
				readStateMissingLogged = true
				log('no ReadStateStore in the client: the unread count can only come from the chat itself')
			}
			return ''
		}
		const state = readState.getReadState?.(id)
		const marker = state?.lastMessageId ?? state?.lastMessageIdSnowflake ?? ''
		return typeof marker === 'string' ? marker : ''
	} catch (error) {
		noteError('getReadState', error)
		return ''
	}
}

let readStateMissingLogged = false

/**
 * Discord's own unread count for a channel, when this client keeps one.
 *
 * The marker is the count; this is the second opinion for a client that answers with the count
 * itself (`ReadStateStore.getUnreadCount(channelId)`). It is only read when there is no marker, so
 * the two can never be added together.
 */
function discordUnread(id: string): number | null {
	try {
		const count = store('ReadStateStore')?.getUnreadCount?.(id)
		if (typeof count === 'number' && Number.isFinite(count)) return Math.max(0, Math.trunc(count))
	} catch (error) {
		noteError('getUnreadCount', error)
	}
	return null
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
	return signatureText(text)
}

/**
 * The sticker pictures a message carries as links.
 *
 * A sticker link is how Fake Nitro sends and renders a sticker on an account without Nitro, so the
 * panel treats one as the sticker it is: the picture is drawn and the link is not left in the text.
 * Both shapes count - a bare link, and the markdown link a sender wraps it in.
 */
function stickerLinksIn(content: unknown): string[] {
	return typeof content === 'string' ? stickerPictures(content) : []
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
	for (const sticker of stickersOf(message)) {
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
/**
 * A message as the panel draws it: its line, and the pictures that line needs.
 *
 * The mentions and channel links are already readable by this point; what is left is the two
 * expression shapes. An emoji, written as Discord's token or sent as a link, becomes one placeholder
 * with its picture in `emojis`, which is what the native half draws. A sticker link leaves the line
 * and becomes a picture under the row.
 */
function panelBody(message: Any, mine: boolean): Drawn {
	const drawn =
		typeof message?.content === 'string'
			? draw(readable(message.content, message))
			: { text: '', emojis: [] as string[], stickers: [] as string[] }
	drawn.text = drawn.text.replace(/\s+/g, ' ').trim()
	if (drawn.text) return drawn
	drawn.text = emptyLine(message, mine)
	return drawn
}

/** The line a message with no text of its own gets, so it never reaches the panel blank. */
function emptyLine(message: Any, mine: boolean): string {
	// A sticker that came as a link has its picture drawn under this row: the row keeps its place
	// without the link written out as text, and without an empty line above the picture.
	if (stickerLinksIn(message?.content).length > 0) return ''
	if (toList(message?.attachments).length > 0) return ''
	if (stickersOf(message).length > 0) return ''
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
 * The picker's lists, built when the panel asks for them and sent as they are ready.
 *
 * Two rules keep the card quick, because the whole set is thousands of items:
 *
 * - one tab at a time. The Emojis tab asks for emoji, the Stickers tab for stickers, and a tab that
 *   is never opened is never built.
 * - sent in batches, per server, as each is read. The first batch goes over at once so the card has
 *   real tiles in it, and the rest fill in behind, with the panel showing a loading row until the
 *   last one lands.
 *
 * A tile is a tuple - server, id, name, and one flag - and the native half builds the picture url
 * and the send text when it draws or taps the tile. Building those strings for every emoji in every
 * server was most of the payload, and none of it was needed for a tile nobody had scrolled to.
 */
const EMOJI_PER_GUILD = 80
const STICKER_PER_GUILD = 40
const CHUNK_ITEMS = 400

function storeNamed(name: string): Any | null {
	try {
		return (Stores as Any)?.[name] ?? null
	} catch {
		return null
	}
}

/**
 * Anything list-shaped, as a plain array.
 *
 * Discord's own collections are Maps, or Map-like objects with `values()`; a store may answer with a
 * plain object keyed by id; a guild may carry its emoji as a plain array. All of those are the same
 * list here, and anything else is empty. Reading arrays only is how a tab came back with nothing
 * drawn on a build whose stores answered in a collection.
 */
function toList(value: unknown): Any[] {
	if (!value || typeof value !== 'object') return []
	if (Array.isArray(value)) return value as Any[]
	const anyValue = value as Any
	const out: Any[] = []
	try {
		if (typeof anyValue.forEach === 'function' && typeof anyValue.values === 'function') {
			anyValue.forEach((item: Any) => out.push(item))
			if (out.length > 0) return out
		}
	} catch {
		out.length = 0
	}
	try {
		if (typeof anyValue.values === 'function') return Array.from(anyValue.values() as Iterable<Any>)
	} catch {
		// Not an iterator after all; fall through to the plain-object read.
	}
	try {
		return Object.values(anyValue) as Any[]
	} catch {
		return []
	}
}

/** What a value looks like, for the log, so an empty tab says why it is empty. */
function shapeOf(value: unknown): string {
	if (value === null || value === undefined) return 'none'
	if (Array.isArray(value)) return `array(${value.length})`
	if (typeof value !== 'object') return typeof value
	const anyValue = value as Any
	const size = typeof anyValue.size === 'number' ? `,size=${anyValue.size}` : ''
	const values = typeof anyValue.values === 'function' ? ',values()' : ''
	let keys = '?'
	try {
		keys = Object.keys(anyValue).slice(0, 3).join('|')
	} catch {
		keys = '?'
	}
	return `object(${keys}${size}${values})`
}

/** Every guild object the client holds, in the order the client lists them. */
function guildObjects(): Any[] {
	try {
		const guilds = storeNamed('GuildStore')?.getGuilds?.() ?? {}
		return Array.isArray(guilds) ? guilds : (Object.values(guilds) as Any[])
	} catch (error) {
		noteError('reading the guild store', error)
		return []
	}
}

/** A store's answer as a record keyed by guild id, whichever of the shapes it came in. */
function toRecord(value: unknown): Any {
	const out: Any = {}
	if (!value || typeof value !== 'object') return out
	const anyValue = value as Any
	try {
		if (typeof anyValue.forEach === 'function' && typeof anyValue.values === 'function') {
			anyValue.forEach((item: Any, key: unknown) => {
				out[String(key)] = item
			})
			return out
		}
		for (const [key, item] of Object.entries(anyValue)) out[key] = item
	} catch (error) {
		noteError('reading a store by key', error)
	}
	return out
}

const EMOJI_STORES = ['EmojiStore', 'GuildEmojiStore', 'ExpressionStore']

/** How many emoji a store's answer holds for these guilds, looked up by id and through a walked record. */
function emojiCountFor(store: Any, byGuild: Any, guilds: Any[]): number {
	let count = 0
	for (const guild of guilds) {
		const guildId = String(guild?.id ?? '')
		if (!guildId) continue
		const entry = store?.[guildId] ?? byGuild?.[guildId]
		count += toList(entry?.emojis ?? entry).length
	}
	return count
}

/**
 * The emoji store, read the way 1.0.5 read it: by guild id, straight off the object the store hands
 * back.
 *
 * That is the path that drew 2480 emoji on his phone, and it is the primary one here, because his
 * store answers with an object that enumerates nothing: `Object.keys` on it is empty and walking it
 * finds no guilds at all, while `store[guildId]` hands back that guild's `{ emojis: [...] }`. A
 * record walked out of the store is kept beside it for the builds that do enumerate, and the log
 * prints both counts, so a store that answers only one way says which.
 */
function pickEmojiStore(guilds: Any[]): { store: Any; byGuild: Any; from: string } {
	let first: { store: Any; byGuild: Any; from: string } | null = null
	for (const storeName of EMOJI_STORES) {
		const named = storeNamed(storeName)
		if (!named || typeof (named as Any).getGuilds !== 'function') continue
		let raw: Any = null
		try {
			raw = (named as Any).getGuilds() ?? null
		} catch (error) {
			noteError(`${storeName}.getGuilds`, error)
			continue
		}
		if (!raw) continue
		const answer = { store: raw, byGuild: toRecord(raw), from: `${storeName}.getGuilds` }
		if (emojiCountFor(answer.store, answer.byGuild, guilds) > 0) return answer
		first = first ?? answer
	}
	return first ?? { store: null, byGuild: {}, from: 'no emoji store answered' }
}

/**
 * A guild's emoji: its own list, whatever the emoji store has for it, and both when both answer.
 *
 * Read as a union and de-duplicated by id, because a build may put a guild's emoji on the guild, in
 * the store, or in both, and an emoji that exists in either place should be drawn.
 */
function emojisOfGuild(guild: Any, emojiStore: { store: Any; byGuild: Any }): Any[] {
	const guildId = String(guild?.id ?? '')
	const entry = emojiStore?.store?.[guildId] ?? emojiStore?.byGuild?.[guildId]
	const out: Any[] = []
	const seen = new Set<string>()
	for (const emoji of [...toList(guild?.emojis), ...toList(entry?.emojis ?? entry)]) {
		const id = String(emoji?.id ?? '')
		const name = String(emoji?.name ?? '')
		if (!id || !name || seen.has(id)) continue
		seen.add(id)
		out.push(emoji)
	}
	return out
}

/** Whether an object is a sticker, in any of the shapes Discord has used for one. */
function looksLikeSticker(value: Any): boolean {
	if (!value?.id || !value?.name) return false
	return (
		value.format_type !== undefined ||
		value.formatType !== undefined ||
		value.available !== undefined ||
		value.tags !== undefined ||
		value.guild_id !== undefined ||
		value.guildId !== undefined ||
		value.description !== undefined
	)
}

/**
 * Everything that looks like a sticker, out of whatever shape a store answers with: an array, a Map,
 * a collection, a plain object of stickers, or a map of guilds to any of those.
 */
function flattenStickers(value: unknown, out: Any[], depth = 0): void {
	if (!value || depth > 3 || out.length > 4000) return
	if (typeof value !== 'object') return
	if (looksLikeSticker(value as Any)) {
		out.push(value as Any)
		return
	}
	for (const item of toList(value)) flattenStickers(item, out, depth + 1)
}

const STICKER_STORES = ['StickersStore', 'StickerStore', 'GuildStickersStore', 'StickerPacksStore']
const STICKER_METHODS = ['getAllGuildStickers', 'getGuildStickers', 'getAllStickers', 'getStickers']

/** Every sticker the client holds, and which store answered with how many. */
function allStickers(): { list: Any[]; from: string } {
	const found: Any[] = []
	const tried: string[] = []
	for (const storeName of STICKER_STORES) {
		const store = storeNamed(storeName)
		if (!store) {
			tried.push(`${storeName} (no such store)`)
			continue
		}
		for (const method of STICKER_METHODS) {
			if (typeof (store as Any)[method] !== 'function') continue
			const before = found.length
			let answered = 'threw'
			try {
				flattenStickers((store as Any)[method](), found)
				answered = String(found.length - before)
			} catch (error) {
				noteError(`${storeName}.${method}`, error)
			}
			tried.push(`${storeName}.${method}=${answered}`)
			if (found.length > 0) break
		}
		if (found.length > 0) break
	}
	const from = found.length > 0 ? tried[tried.length - 1] : `nothing found: ${tried.join(', ')}`
	return { list: found, from }
}

/**
 * A server's own picture, built from the icon hash Discord keeps on the guild.
 *
 * The hash is `icon` on every build so far, and `iconHash` on a few: both are read, because a
 * server with a picture that falls back to its initial is the one thing that looks broken. A server
 * with no hash at all has no picture, and the panel draws its initial.
 */
function guildIcon(guildId: string, guild: Any): string {
	const hash = String(guild?.icon ?? guild?.iconHash ?? '')
	if (!hash) return ''
	return `https://cdn.discordapp.com/icons/${guildId}/${hash}.${hash.startsWith('a_') ? 'gif' : 'png'}?size=64`
}

/**
 * One tab's items, a batch at a time, as they are read.
 *
 * `replace` marks the first batch, so the panel clears what it had and starts this list; `done`
 * marks the last, so it knows to stop showing the loading row.
 *
 * A session's first read can come back empty while the client's stores are still filling, so a tab
 * that draws nothing is read once more before the panel is told it is empty. Every read logs how
 * many items each source gave and what shape it answered in, so a tab that draws nothing says why
 * in the log instead of going quiet.
 */
export async function pushPickerTab(tab: string): Promise<void> {
	const started = Date.now()
	const wantStickers = tab === 'stickers'

	const run = async (): Promise<{
		sent: number
		servers: number
		withIcon: number
		withoutIcon: number
		sources: string
	}> => {
		const guilds = guildObjects()
		const emojiStore = wantStickers
			? { store: null as Any, byGuild: {} as Any, from: '' }
			: pickEmojiStore(guilds)
		const stickers = wantStickers ? allStickers() : { list: [] as Any[], from: '' }
		const stickersByGuild = new Map<string, Any[]>()
		for (const sticker of stickers.list) {
			const id = String(sticker?.guild_id ?? sticker?.guildId ?? '')
			if (!id) continue
			const list = stickersByGuild.get(id) ?? []
			list.push(sticker)
			stickersByGuild.set(id, list)
		}

		const guildRows = guilds
			.map((guild) => String(guild?.id ?? ''))
			.map((id, index) => ({ id, name: String(guilds[index]?.name ?? '') || 'Server', icon: guildIcon(id, guilds[index]) }))
			.filter((guild) => guild.id.length > 0)

		let batch: unknown[][] = []
		let first = true
		let sent = 0
		const flush = async (done: boolean): Promise<void> => {
			await call('pushChat', [
				JSON.stringify({
					pickerOnly: true,
					tab,
					replace: first,
					done,
					...(first ? { guilds: guildRows } : {}),
					items: batch,
				}),
			])
			sent += batch.length
			first = false
			batch = []
		}

		let onGuild = 0
		let byId = 0
		let inRecord = 0
		for (const guild of guilds) {
			const guildId = String(guild?.id ?? '')
			if (!guildId) continue
			let kept = 0
			if (!wantStickers) {
				onGuild += toList(guild?.emojis).length
				byId += toList(emojiStore.store?.[guildId]?.emojis ?? emojiStore.store?.[guildId]).length
				inRecord += toList(emojiStore.byGuild?.[guildId]?.emojis ?? emojiStore.byGuild?.[guildId]).length
				for (const emoji of emojisOfGuild(guild, emojiStore)) {
					const id = String(emoji?.id ?? '')
					const name = String(emoji?.name ?? '')
					if (!id || !name || kept >= EMOJI_PER_GUILD) continue
					kept += 1
					batch.push([guildId, id, name, emoji?.animated === true ? 1 : 0])
					if (batch.length >= CHUNK_ITEMS) await flush(false)
				}
			} else {
				for (const sticker of [...toList(guild?.stickers), ...(stickersByGuild.get(guildId) ?? [])]) {
					const id = String(sticker?.id ?? '')
					const name = String(sticker?.name ?? '')
					const raw = sticker?.format_type ?? sticker?.formatType
					const format = typeof raw === 'number' ? raw : 1
					if (!id || !name || kept >= STICKER_PER_GUILD) continue
					// 3 is a Lottie sticker: nothing still to draw in a tile.
					if (format === 3 || sticker?.available === false) continue
					kept += 1
					batch.push([guildId, id, name, format === 4 ? 'gif' : 'png'])
					if (batch.length >= CHUNK_ITEMS) await flush(false)
				}
			}
		}
		await flush(true)

		let withIcon = 0
		let withoutIcon = 0
		for (const guild of guildRows) {
			if (guild.icon) withIcon += 1
			else withoutIcon += 1
		}
		const sources = wantStickers
			? `stickers: ${stickers.from}`
			: `emoji: on the guild ${onGuild}, by guild id ${byId}, walked record ${inRecord}, store ${emojiStore.from} ${shapeOf(emojiStore.store)}`
		return { sent, servers: guildRows.length, withIcon, withoutIcon, sources }
	}

	const outcome = await run()
	log(
		`the ${tab} tab sent ${outcome.sent} tiles from ${outcome.servers} servers in ${Date.now() - started}ms ` +
			`(${outcome.withIcon} servers with a picture, ${outcome.withoutIcon} with no picture hash) (${outcome.sources})`,
	)
	if (outcome.sent === 0) {
		const first = guildObjects()[0]
		log(
			`the ${tab} tab is empty: guilds ${shapeOf(storeNamed('GuildStore')?.getGuilds?.())}, ` +
				`first guild emojis ${shapeOf(first?.emojis)} stickers ${shapeOf(first?.stickers)}; ` +
				'the next open reads the stores again',
		)
	}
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
		const unread = marker
			? incoming.filter((message) => newer(String(message.id), marker)).length
			: (discordUnread(id) ?? 0)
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

/** A line under the panel's field, so a message that did not go says why instead of vanishing. */
async function tellPanel(text: string): Promise<void> {
	try {
		await setPanelNote(text)
	} catch (error) {
		noteError('telling the panel', error)
	}
}

export async function pushChatToNative(): Promise<void> {
	const started = Date.now()
	// How much of the chat the panel wants. The history fetch below needs it, so it is read here.
	const wanted = Math.min(100, Math.max(1, settings().messages))
	const newest = pinnedChat() ?? newestDmSoon()
	let askedForHistory = false
	if (newest && newest.messages.length < Math.min(20, wanted)) {
		askedForHistory = true
		// Discord puts the message it has just received into the store even for a DM whose history was
		// never loaded, so "the store is empty" almost never held and the panel stayed on that one
		// message: her complaint. Anything thinner than a screenful counts as not loaded and is asked
		// for once; the guard inside makes that once per channel.
		void fetchHistory(newest.id)
	}
	const picked = Date.now() - started
	if (picked > 400) log(`picking the chat took ${picked}ms`)
	// The store is empty until the history asked for above arrives, and a push of nothing is an
	// empty panel for the three seconds until the next tick. The history lands as a message event,
	// which runs this again, so this one is skipped instead of pushing a chat with no messages.
	if (askedForHistory && newest && newest.messages.length === 0 && newest.id === channelId) {
		logOnce('empty-first-push', 'the chat had no messages held yet, so the first push waited for the history')
		return
	}

	if (!newest) {
		if (channelId) {
			channelId = ''
			channelName = ''
			localMarker = ''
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

	const held = new Map<string, Any>()
	for (const message of newest.messages) {
		if (typeof message?.id !== 'string') continue
		// A store that hands the same message over twice would otherwise be drawn twice.
		if (!held.has(message.id)) held.set(message.id, message)
	}
	const sorted = [...held.values()].sort((a, b) => (newer(String(b.id), String(a.id)) ? -1 : 1))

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
			// The store holds the very message that was sent, by its own id: the local copy is not
			// added at all. This is the one that settles a plain message, whose two copies used to
			// be drawn by two different paths - the local one as a small picture, the stored one as
			// the row it should be.
			if (sent.id && sorted.some((message) => String(message?.id) === sent.id)) return false
			// A sticker comes back as a sticker, with no text of its own, so the echo is recognised
			// by the sticker it carries - in the message's sticker list, or in a picture url - and
			// not by the line. Without this the panel drew it twice: once as his own copy and once
			// from the store, which is what "I sent one and the panel shows two" was.
			if (sent.stickers.length > 0) {
				return !sorted.some((message) => {
					if (!sentAfter(message, sent)) return false
					if (stickerIdsOf(message).some((id) => sent.stickers.includes(id))) return true
					return imageUrls(message).some((url) => sent.stickers.includes(stickerIdFromUrl(url)))
				})
			}
			// An emoji is the same: the echo may spell it as a token where he sent a link.
			if (sent.emojis.length > 0) {
				return !sorted.some((message) => {
					if (typeof message?.content !== 'string') return false
					if (!sentAfter(message, sent)) return false
					return emojiIdsInText(message.content).some((id) => sent.emojis.includes(id))
				})
			}
			const wanted = emojiSignature(sent.text)
			return !sorted.some((message) => {
				if (typeof message?.content !== 'string') return false
				if (emojiSignature(message.content) !== wanted) return false
				return sentAfter(message, sent)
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

	// The count is Discord's own read state and nothing else: the messages newer than the marker it
	// keeps for this channel. It used to fall back to counting every message this plugin had not seen
	// before, which put a count of eighteen on a chat he had read.
	const own = marker ? null : discordUnread(channelId)
	let unread = 0
	let source = 'nothing: this chat has no read state'
	if (!me) {
		// Without his id every message looks like somebody else's, so a count here would be a lie.
		unread = 0
		source = 'nothing: his user id is not reachable yet'
	} else if (marker) {
		unread = incoming.filter((message) => newer(String(message.id), marker)).length
		source = `ReadStateStore.getReadState(${channelId}).lastMessageId ${marker}`
	} else if (own !== null) {
		unread = own
		source = `ReadStateStore.getUnreadCount(${channelId})`
	}

	if (unread !== lastLoggedUnread || source !== lastUnreadSource) {
		log(`unread ${unread} (${source})`)
		lastLoggedUnread = unread
		lastUnreadSource = source
	}

	// The cheap question first: has anything about this chat moved at all? The rows below cost a
	// draw and a few passes over every message's text, and that used to be paid on every tick even
	// when the chat was standing still - the largest single cost of the poll, on Discord's thread.
	const newestId = sorted.length > 0 ? String(sorted[sorted.length - 1].id ?? '') : ''
	const quick =
		`${channelId}|${channelName}|${avatarUrl}|${myAvatarUrl}|${memberAvatars.join(',')}|` +
		`${newestId}|${sorted.length}|${Math.min(unread, 99)}|` +
		`${unsent.map((sent) => sent.id || sent.text).join('\u0002')}`
	if (quick === lastQuick) {
		if (!pushPaused) {
			pushPaused = true
			log(`pushes paused: the chat is unchanged (${sorted.length} messages held)`)
		}
		return
	}
	lastQuick = quick

	// The poll runs every few seconds and the chat mostly does not change. A push carries up to a
	// hundred messages, so an unchanged chat is not pushed at all: that keeps the bridge quiet and
	// the panel from rebuilding itself for nothing.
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
				const body = system
					? { text: systemLine(message), emojis: [] as string[] }
					: panelBody(message, mine)
				// Anything that is not an ordinary message and has nothing readable still gets a line, so
				// an entry can never vanish from the panel; the type in it is the clue for the next build.
				if (!body.text && !ORDINARY_TYPES.has(type)) body.text = `System message (type ${type})`
				return {
					author: message.author?.globalName ?? message.author?.username ?? '',
					avatarUrl: mine ? '' : (senderAvatars.get(String(message.author?.id ?? '')) ?? ''),
					text: body.text.slice(0, 300),
					mine,
					system,
					images: system ? [] : imageUrls(message).slice(0, 3),
					// One picture per placeholder, in order: the native half draws them by position.
					emojis: system ? [] : body.emojis.slice(0, 32),
				}
			})
			// A message with nothing readable at all is dropped rather than drawn as an empty row -
			// but a message whose content is a picture keeps its place, because the picture is the
			// message. That is the sticker that used to reach the panel as a blank line.
			.filter((message) => message.text.length > 0 || message.images.length > 0)
			// His own replies from here go last, so one sent a moment ago is in the list at once.
			.concat(
				unsent.map((sent) => {
					const drawn = draw(readable(sent.text))
					return {
						author: 'You',
						avatarUrl: '',
						text: drawn.text.replace(/\s+/g, ' ').trim().slice(0, 300),
						mine: true,
						system: false,
						images: drawn.stickers.slice(0, 3),
						emojis: drawn.emojis.slice(0, 32),
					}
				}),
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
				let result: unknown = fn.method.apply(fn.receiver, shape.args)
				if (result && typeof (result as Promise<unknown>).then === 'function') {
					result = await (result as Promise<unknown>)
				}
				log(`the reply went in through ${shape.label} (found at ${fn.label}, called with its own object as receiver)`)
				if (optimistic) rememberSent(text, undefined, sentIdOf(result))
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
	// A tap in the picker arrives as the jar recorded it: the link, and what the real send would be.
	// Read before the text, so a tap is never sent as a typed reply.
	let picked: { link?: string; real?: string; sticker?: string } | null = null
	try {
		const raw = await takeExpression()
		if (raw) picked = JSON.parse(raw) as { link?: string; real?: string; sticker?: string }
	} catch (error) {
		noteError('takeExpression', error)
	}
	if (picked) {
		if (!channelId) {
			log('the picked expression was dropped: no chat picked yet')
			return
		}
		resolveSendPath()
		const real = settings().sendReal === true
		const link = String(picked.link ?? '')
		if (real && picked.sticker) {
			if (await deliverSticker(String(picked.sticker))) {
				// The row shown while it settles is the sticker's picture, which is what a real
				// sticker message draws as: the link is only the fallback that was never used.
				rememberSent(link, String(picked.sticker), lastStickerSendId)
				return
			}
			log('the real sticker send was refused; sending the link instead')
		} else if (real && picked.real) {
			// Sent as Discord's own markup, but shown from the link shape: the panel leaves a bare
			// <:name:id> token for the jar to draw, and the jar does not draw one in a row this side
			// builds, so the row would show the token as text. The echo is matched by the emoji's
			// signature either way, so the row still disappears when Discord's copy arrives.
			if (await deliverText(String(picked.real), false)) {
				rememberSent(link || String(picked.real))
				return
			}
			log('the real emoji send was refused; sending the link instead')
		}
		if (!link) {
			log('the picked expression had nothing to send')
			return
		}
		if (await deliverText(link)) return
		log('the picked expression was dropped: nothing took it')
		try {
			await restoreDraft(link)
		} catch (error) {
			noteError('restoring the draft', error)
		}
		return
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
 * A picked sticker, sent as a sticker.
 *
 * The message carries `sticker_ids` instead of text, and Discord answers with `sticker_items`, so
 * everyone in the channel sees a real sticker and not a link that looks like one. Whether an account
 * may send a given sticker is not ours to decide - a guild sticker is Nitro-only for most accounts -
 * so every shape is tried, and the caller sends the link when none of them takes it.
 */
async function deliverSticker(stickerId: string): Promise<boolean> {
	const module = sendModule
	if (!module || !stickerId) {
		log(
			`the sticker send has no path: module ${module ? 'present' : 'missing'}, ` +
				`sticker ${stickerId ? 'present' : 'missing'}`,
		)
		return false
	}
	const nonce = messageNonce()
	const payload = { sticker_ids: [stickerId], nonce, ttl: false, tts: false }
	// What this build offers and what is being handed to it, once per attempt: a sticker that does not
	// go has to say which shape was tried and what came back, or the next log is a guess again.
	log(
		`sticker send: id ${stickerId} (${typeof stickerId}, ${stickerId.length} characters), ` +
			`sendStickers is a ${typeof (module as Any).sendStickers}, ` +
			`sendMessage is a ${typeof (module as Any).sendMessage}, ` +
			`_sendMessage is a ${typeof (module as Any)._sendMessage}, ` +
			`payload keys ${Object.keys(payload).join(',')}`,
	)
	// The client's own sticker path first: this build's message actions carry a separate sendStickers,
	// and that is what Discord's sticker button goes through. A sticker handed to sendMessage arrives
	// as an empty message and is refused, which is what the three shapes below used to do.
	const shapes: { label: string; method: string; args: any[] }[] = [
		{
			label: 'sendStickers(channelId, [id], undefined, {})',
			method: 'sendStickers',
			args: [channelId, [stickerId], undefined, {}],
		},
		{ label: 'sendMessage(channelId, {sticker_ids}, {})', method: 'sendMessage', args: [channelId, payload, {}] },
		{ label: '_sendMessage(channelId, {sticker_ids}, {})', method: '_sendMessage', args: [channelId, payload, {}] },
		{ label: 'sendMessage(channelId, {sticker_ids}, {nonce})', method: 'sendMessage', args: [channelId, payload, { nonce }] },
	]
	for (const shape of shapes) {
		const fn = sendMethodOf(module, shape.method)
		if (!fn) {
			log(`sticker shape ${shape.label}: ${shape.method} is not on this build`)
			continue
		}
		try {
			let result: unknown = fn.method.apply(fn.receiver, shape.args)
			if (result && typeof (result as Promise<unknown>).then === 'function') {
				result = await (result as Promise<unknown>)
			}
			log(`the sticker went in through ${shape.label} (found at ${fn.label})`)
			lastStickerSendId = sentIdOf(result)
			return true
		} catch (error) {
			noteError(shape.label, error)
			log(`sticker shape ${shape.label} was refused: ${describeError(error)}`)
		}
	}
	log('no sticker shape took it')
	return false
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
	try {
		lookUpSendPath()
	} catch (error) {
		// Called from start(), where a throw is a plugin the client disables: it is caught here.
		noteError('looking up the send path', error)
	}
}

function lookUpSendPath(): void {
	// What the plugin surface actually offers, so one log line lists it instead of one guess at a
	// time. The app's action exports are a dead end (they carry only sheets, alerts and toasts).
	log(`the finders offer: ${Object.keys(Finders ?? {}).join(', ')}`)
	log(`the discord finders offer: ${Object.keys(DiscordFinders ?? {}).join(', ')}`)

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
	lastLoggedUnread = -1
	log('unread cleared')
}
