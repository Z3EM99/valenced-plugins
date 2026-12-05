/**
 * What the plugin remembers, per channel.
 *
 * `clearedAt` hides every message that was already there when the chat was cleared.
 * `hidden` holds single message ids hidden one by one. Both live in the plugin's
 * own storage file, so they survive restarts and plugin updates.
 */
export interface ChannelHide {
	/** Hides every message with a timestamp at or before this one, in ms. */
	clearedAt?: number
	/** Message ids hidden one by one. */
	hidden?: string[]
}

export interface Settings {
	channels: Record<string, ChannelHide>
}

const empty: Settings = { channels: {} }

let settings: Settings = empty
let storage: any = null

function normalize(value: any): Settings {
	const channels: Record<string, ChannelHide> = {}
	const raw = value?.channels
	if (raw && typeof raw === 'object') {
		for (const [id, state] of Object.entries<any>(raw)) {
			if (!state || typeof state !== 'object') continue
			const next: ChannelHide = {}
			if (typeof state.clearedAt === 'number') next.clearedAt = state.clearedAt
			if (Array.isArray(state.hidden)) {
				next.hidden = state.hidden.filter((id: unknown) => typeof id === 'string')
			}
			channels[id] = next
		}
	}
	return { channels }
}

/** Points the plugin at its storage file and reads what is already saved. */
export function bind(jsonStorage: any) {
	storage = jsonStorage
	try {
		if (jsonStorage?.cache) settings = normalize(jsonStorage.cache)
	} catch {
		/* keep the empty settings */
	}
	try {
		const pending = jsonStorage?.get?.()
		if (pending && typeof pending.then === 'function') {
			pending.then((value: any) => {
				settings = normalize(value)
			})
		}
	} catch {
		/* keep what we have */
	}
}

function persist() {
	try {
		storage?.set?.(settings, true)
	} catch {
		/* the in-memory copy still hides things until the app restarts */
	}
}

export function stateOf(channelId: string): ChannelHide {
	if (!channelId) return {}
	return settings.channels[channelId] ?? {}
}

/** Whether this message is hidden in this channel. */
export function isHidden(channelId: string, message: any): boolean {
	if (!channelId || !message) return false
	const state = settings.channels[channelId]
	if (!state) return false

	const id = message.id == null ? '' : String(message.id)
	if (id && state.hidden && state.hidden.indexOf(id) !== -1) return true

	if (!state.clearedAt) return false
	const stamp = Number(message.timestamp?.valueOf?.() ?? message.timestamp ?? 0)
	return stamp > 0 && stamp <= state.clearedAt
}

/** Hides the whole conversation as it is right now. New messages still arrive. */
export function clearChannel(channelId: string) {
	if (!channelId) return
	const state = { ...stateOf(channelId) }
	state.clearedAt = Date.now()
	settings = { channels: { ...settings.channels, [channelId]: state } }
	persist()
}

/** Hides single messages. */
export function hideMessages(channelId: string, ids: string[]) {
	if (!channelId || !ids.length) return
	const state = { ...stateOf(channelId) }
	const set = new Set(state.hidden ?? [])
	for (const id of ids) set.add(id)
	state.hidden = [...set]
	settings = { channels: { ...settings.channels, [channelId]: state } }
	persist()
}

/** Brings a channel back to normal. */
export function restoreChannel(channelId: string) {
	if (!channelId || !settings.channels[channelId]) return
	const channels = { ...settings.channels }
	delete channels[channelId]
	settings = { channels }
	persist()
}

/** How many channels the plugin is hiding something in. */
export function hiddenChannelCount(): number {
	return Object.keys(settings.channels).length
}

/** Brings every channel back to normal. */
export function restoreAll() {
	settings = { channels: {} }
	persist()
}
