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
	/** Whether a message's text takes the colour of the author's top role. */
	textRoleColor: boolean
	/** Whether a message's text takes the custom colour below. */
	textCustomColor: boolean
	/** The text colour used when the custom text colour is on. */
	textColor: string
	/** Where a bubble's colour comes from. */
	mode: Mode
	/** The colour of the user's own bubbles, in both modes. */
	mine: string
	/** The colour of everyone else's bubbles in Custom mode. */
	others: string
	/** Corner radius, in dp. */
	radius: number
	/** How see-through the bubble's fill is, 0 solid to 100 invisible. */
	fill: number
	/** How see-through the bubble's border is, 0 solid to 100 invisible. */
	border: number
	/** Whether the border is drawn at all. */
	borderOn: boolean
	/** Whether the avatar sits inside the bubble instead of beside it. */
	avatarInside: boolean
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
	textRoleColor: false,
	textCustomColor: false,
	textColor: '#DBDEE1',
	mode: 'custom',
	mine: '#7C5CFF',
	others: '#2B7FFF',
	radius: 16,
	fill: 20,
	border: 45,
	borderOn: true,
	avatarInside: false,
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
