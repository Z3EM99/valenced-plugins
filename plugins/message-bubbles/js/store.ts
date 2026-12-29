/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The settings themselves, with no React and no runtime imports, so the harness
 * can drive every decision the plugin makes without a phone.
 */

export type Mode = 'custom' | 'role'
export type Chats = 'dms' | 'servers' | 'both'
export type Width = 'fit' | 'full'
export type Avatar = 'outside' | 'inside'


export interface Settings {
	/** Whether a bubble is drawn at all. Off clears what the jar painted. */
	bubbleOn: boolean
	/**
	 * The bubble style he picked, by id, or an empty string when he set the colours by
	 * hand. Storage keeps the id so the screen never claims a style it is not showing.
	 */
	preset: string
	/** The border's width in dp. 0 is no border. */
	borderWidth: number
	/** Space between the text and the bubble's edge, in dp. */
	padding: number
	/** A link to a picture drawn inside the pill instead of its colour. */
	imageUrl: string
	/**
	 * Whether a message that carries only a picture gets a bubble.
	 *
	 * Off by default, so a fresh install is text only. The jar is what decides
	 * whether it can dress one, and it reads this key to know whether it should.
	 */
	mediaImages: boolean
	/**
	 * Whether a sticker, or a message that is nothing but emoji, gets a bubble.
	 *
	 * Off by default, and its own switch: a sticker and a picture are not the same
	 * thing to want bubbles on. Same rule as mediaImages - the jar decides.
	 */
	mediaStickers: boolean
	/** Where a bubble's colour comes from. */
	mode: Mode
	/**
	 * The one bubble colour. His own messages and everyone else's take the same
	 * colour, which is why the jar no longer has to work out which message is his.
	 */
	colour: string
	/** Corner radius, in dp. */
	radius: number
	/** How see-through the bubble's fill is, 0 solid to 100 invisible. */
	fill: number
	/** How see-through the bubble's border is, 0 solid to 100 invisible. */
	border: number
	/** Whether the border is drawn at all. */
	borderOn: boolean
	/** Where the border's colour comes from: its own colour, or the bubble's. */
	borderMode: 'custom' | 'role'
	/** The border's own colour, when borderMode is custom. */
	borderColour: string
	/** A bubble as wide as the message or as wide as the chat. */
	width: Width
	/** Whether the avatar sits inside the bubble or beside it. */
	avatar: Avatar
	/** Which chats get bubbles. */
	chats: Chats
	/** DM channel ids left alone. */
	blockedDms: string[]
	/** Server (guild) ids left alone. */
	blockedServers: string[]
}

export const DEFAULTS: Settings = {
	bubbleOn: true,
	preset: '',
	borderWidth: 0,
	padding: 8,
	imageUrl: '',
	mediaImages: false,
	mediaStickers: false,
	mode: 'custom',
	colour: '#2B7FFF',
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
}

/** The storage the plugin was started with, or null before start and after stop. */
let bound: { cache?: Settings } | null = null

export function bind(storage: { cache?: Settings } | null): void {
	bound = storage
}

/** The settings in force, with every field filled from the defaults. */
export function settings(): Settings {
	const cache = bound?.cache
	if (!cache) return { ...DEFAULTS }
	return {
		...DEFAULTS,
		...cache,
		blockedDms: Array.isArray(cache.blockedDms) ? cache.blockedDms : [],
		blockedServers: Array.isArray(cache.blockedServers)
			? cache.blockedServers
			: [],
	}
}

/**
 * Writes one or more fields. The plugin's storage wants a whole object back, so
 * the current settings are spread first and the change on top.
 */
export function update(patch: Partial<Settings>): Settings {
	const next = { ...settings(), ...patch }
	if (bound) bound.cache = next
	return next
}
