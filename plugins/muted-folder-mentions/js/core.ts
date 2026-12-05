import { Stores } from '@valenced/discord/flux'

const stores = () => Stores as any

/** How long the folder layout is cached, in ms. Folders change rarely. */
const CACHE_MS = 3000
let cache: { at: number; ids: Set<string> } | null = null

/** Every guild id that sits inside a folder on the server bar. */
export function guildsInFolders(): Set<string> {
	const now = Date.now()
	if (cache && now - cache.at < CACHE_MS) return cache.ids

	const ids = new Set<string>()
	try {
		const folders = stores().UserSettingsProtoStore?.getGuildFolders?.()
		if (Array.isArray(folders)) {
			for (const folder of folders) {
				// An entry without a folderId is a server that is not in a folder.
				if (folder?.folderId == null || folder.folderId === 0) continue
				for (const id of folder.guildIds ?? []) ids.add(String(id))
			}
		}
	} catch {
		/* Discord moved the folder store: treat everything as "not in a folder". */
	}

	cache = { at: now, ids }
	return ids
}

/** Whether the guild is muted, asked in every shape the store has used. */
export function isMuted(guildId: string): boolean {
	const s = stores()
	try {
		const ug = s.UserGuildSettingsStore
		if (typeof ug?.isMuted === 'function') return ug.isMuted(guildId) === true
		const settings =
			ug?.getUserGuildSettings?.(guildId) ??
			ug?.getSettingsForGuild?.(guildId) ??
			ug?.getGuildSettings?.(guildId)
		if (typeof settings?.muted === 'boolean') return settings.muted
	} catch {
		/* fall through */
	}
	try {
		const guild = s.GuildStore?.getGuild?.(guildId)
		if (typeof guild?.muted === 'boolean') return guild.muted
	} catch {
		/* ignore */
	}
	return false
}

/** The guild a channel belongs to, for the channel-level counts. */
export function guildIdForChannel(channelId: string): string | null {
	try {
		const channel = stores().ChannelStore?.getChannel?.(channelId)
		const guildId = channel?.guild_id ?? channel?.guildId
		if (typeof guildId === 'string' && guildId.length > 0) return guildId
	} catch {
		/* ignore */
	}
	return null
}

/**
 * Muted and inside a folder: the one case this plugin hides.
 *
 * Accepts a guild id or a channel id: the channel header and the channel list ask
 * for counts by channel, so a channel is resolved to its guild first.
 */
export function shouldHide(id: unknown): boolean {
	if (typeof id !== 'string' || id.length === 0) return false

	const inFolders = guildsInFolders()
	if (inFolders.has(id)) return isMuted(id)

	const guildId = guildIdForChannel(id)
	if (!guildId || !inFolders.has(guildId)) return false
	return isMuted(guildId)
}

/** Every method name on the store, own and inherited. */
export function methodNames(store: any): string[] {
	const names = new Set<string>()
	let proto = store
	let guard = 0
	while (proto && proto !== Object.prototype && guard++ < 5) {
		for (const key of Object.getOwnPropertyNames(proto)) names.add(key)
		proto = Object.getPrototypeOf(proto)
	}
	return [...names]
}

/**
 * One guild's read state with the counts this plugin hides taken out.
 *
 * The server bar reads these entries when it draws a folder's own badge: it sums
 * `highImportanceMentionCount` and `lowImportanceMentionCount` over every server
 * in the folder, so a zeroed entry stops counting toward the folder.
 */
export function zeroedGuildState(state: any, hideUnread: boolean): any {
	const next = { ...state }
	next.highImportanceMentionCount = 0
	next.lowImportanceMentionCount = 0
	next.ncMentionCount = 0
	next.mentionCounts = {}
	if (hideUnread) {
		next.unread = false
		next.unreadChannelId = null
		next.unreadByType = {}
	}
	return next
}
