import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { call } from './native'
import { settings } from './store'

/**
 * The chat the bubble stands for, read from Discord's own stores.
 *
 * The most recent DM is picked on start. Everything here is defensive: a store that answers with a
 * different shape is logged and skipped rather than thrown, so a Discord update shows up in the log
 * as one line instead of breaking the bubble.
 */

type Any = Record<string, any>

const counted = new Set<string>()
let seeded = false
let channelId = ''
let channelName = ''

function store(name: string): Any | undefined {
	try {
		return (Stores as unknown as Record<string, Any>)[name]
	} catch {
		return undefined
	}
}

function recentDmId(): string | null {
	const sort = store('PrivateChannelSortStore')
	try {
		const ids = sort?.getPrivateChannelIds?.()
		if (Array.isArray(ids) && ids.length > 0) return ids[0]
	} catch (error) {
		noteError('getPrivateChannelIds', error)
	}

	const channels = store('ChannelStore')
	try {
		const ids = channels?.getDMChannelIds?.()
		if (Array.isArray(ids) && ids.length > 0) return ids[0]
	} catch (error) {
		noteError('getDMChannelIds', error)
	}
	return null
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

function displayName(channel: Any | undefined, other: Any | undefined): string {
	const candidate =
		other?.globalName ?? other?.username ?? channel?.name ?? channel?.recipients?.[0] ?? ''
	return typeof candidate === 'string' && candidate.length > 0 ? candidate : 'Direct message'
}

/** Builds the payload the native half draws, and hands it over. */
export async function pushChatToNative(): Promise<void> {
	if (!channelId) {
		const id = recentDmId()
		if (!id) return
		channelId = id
		const channel = channelOf(id)
		const other = userOf(channel?.recipients?.[0] ?? '')
		channelName = displayName(channel, other)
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

	const messages = rawMessages(channelId)
	const sorted = messages
		.filter((message) => typeof message?.id === 'string')
		.sort((a, b) => (a.id > b.id ? 1 : a.id < b.id ? -1 : 0))
	const recent = sorted.slice(-Math.max(1, settings().messages))

	if (!seeded) {
		for (const message of sorted) counted.add(message.id)
		seeded = true
	}

	let unread = 0
	for (const message of sorted) {
		if (counted.has(message.id)) continue
		counted.add(message.id)
		if (message.author?.id !== me) unread += 1
	}

	if (unread > 0) log(`${unread} new message(s)`)

	const payload = {
		channelId,
		channelName,
		avatarUrl,
		unread: Math.min(unread, 99),
		messages: recent.map((message) => ({
			author: message.author?.globalName ?? message.author?.username ?? '',
			text: typeof message.content === 'string' ? message.content.slice(0, 300) : '',
			mine: message.author?.id === me,
		})),
	}

	await call('pushChat', [JSON.stringify(payload)])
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

	try {
		const module = lookupModule(withProps('sendMessage', 'receiveMessage')) as Any | undefined
		if (!module || typeof module.sendMessage !== 'function') {
			log('no sendMessage module on this build, the reply was dropped')
			return
		}
		const channel = channelOf(channelId) ?? { id: channelId }
		module.sendMessage(
			channel,
			{ content: text, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] },
			false,
			{},
		)
		log(`reply sent (${text.length} characters)`)
	} catch (error) {
		noteError('sending the reply', error)
	}
}

/** The panel opening clears the count, the same way opening the chat would. */
export function clearUnread(): void {
	for (const message of rawMessages(channelId)) {
		if (typeof message?.id === 'string') counted.add(message.id)
	}
}
