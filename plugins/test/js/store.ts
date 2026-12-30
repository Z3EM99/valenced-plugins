/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The settings themselves, with no React and no runtime imports beyond the log line
 * a failed write needs, so the harness can drive every decision the plugin makes
 * without a phone.
 */

import { noteError } from './log.ts'

export type Mode = 'custom' | 'role'
export type Chats = 'dms' | 'servers' | 'both'
/** Which side of the message row a bubble sits on. */
export type Side = 'right' | 'left'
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
	/**
	 * The second colour, when he wants the fill to blend from `colour` to this one.
	 *
	 * Empty is one flat colour, which is what every install has until he presses the
	 * +. The jar already paints a gradient from the style's stops - that is how the
	 * presets work - so two colours are two stops and no new field on the jar side.
	 */
	colourB: string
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
	/**
	 * Which side of the row his own bubbles sit on.
	 *
	 * The two sides are chosen separately on purpose: every combination is his to pick,
	 * including both on the same side, which is what a one-way chat looks like.
	 */
	alignMine: Side
	/** Which side of the row everyone else's bubbles sit on. */
	alignOthers: Side
	/**
	 * The country flag he picked, as its lowercase ISO code, or an empty string for none.
	 *
	 * The jar paints that country's flag behind the message instead of the style, so the
	 * code is the only thing it needs from here.
	 */
	flag: string
	/**
	 * The two colours the message text runs between, as #RRGGBB, or empty for no gradient.
	 *
	 * A pair or nothing: one end on its own is not a gradient, and with neither set the
	 * text keeps the colour it has today, which is his own Custom Text Color plugin's.
	 */
	textFrom: string
	textTo: string
	/**
	 * Whether the text gradient is painted, or the pair is only stored.
	 *
	 * Absent in a storage from before the switch: a pair that is already set is a
	 * gradient that was on, which is what `gradientOn` reads it as.
	 */
	textOn?: boolean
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
	colourB: '',
	radius: 16,
	fill: 20,
	border: 45,
	borderOn: true,
	borderMode: 'role',
	borderColour: '#FFFFFF',
	width: 'fit',
	avatar: 'outside',
	flag: '',
	textFrom: '',
	textTo: '',
	alignMine: 'right',
	alignOthers: 'left',
	chats: 'both',
	blockedDms: [],
	blockedServers: [],
}

/**
 * The client's storage, as much of it as this plugin uses.
 *
 * It is a cache and a write. `cache` is the copy in memory; only `set` writes the
 * file on the phone, and the client's own type says so: "The cached storage object.
 * Set once `get()` is called, and updated on `set()`. You should not modify this
 * directly." 1.2.53 assigned `cache` and never called `set`, so every setting lived
 * in memory only and the file still held the defaults at the next launch.
 */
type Storage = {
	cache?: Settings
	loaded?: boolean
	set?: (value: Settings, replace?: boolean) => Promise<void> | void
}

/** The storage the plugin was started with, or null before start and after stop. */
let bound: Storage | null = null

/**
 * How long a change waits before it is written.
 *
 * A slider drag is a change per frame, and a write per frame for a value only the
 * last of which matters is a lot of disk for nothing. A quarter of a second folds a
 * drag into one write; the value in memory is the new one from the moment he moves
 * the control, so the screen and the jar never wait for the file.
 */
const WRITE_MS = 250

let waiting: { storage: Storage; value: Settings } | null = null
let timer: ReturnType<typeof setTimeout> | null = null

/** Writes whatever is waiting, now: by the timer, and when the plugin stops. */
export function flushStorage(): void {
	if (timer) {
		clearTimeout(timer)
		timer = null
	}

	const job = waiting
	waiting = null
	if (!job || typeof job.storage.set !== 'function') return

	try {
		const done = job.storage.set(job.value, true)
		if (done && typeof done.catch === 'function') {
			done.catch((error: unknown) => noteError('storage write', error))
		}
	} catch (error) {
		noteError('storage write', error)
	}
}

/** Binds the storage, writing anything the last one still owed before it goes. */
export function bind(storage: Storage | null): void {
	if (bound && bound !== storage) flushStorage()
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
 * Writes one or more fields, in memory at once and to the phone a moment later.
 *
 * The whole object goes back, because that is what the client's storage takes. The
 * write is `set`, never an assignment to `cache`: that assignment was the reason a
 * style he picked was gone after a reload.
 */
export function update(patch: Partial<Settings>): Settings {
	const next = { ...settings(), ...patch }
	if (bound) {
		bound.cache = next
		if (typeof bound.set === 'function') {
			waiting = { storage: bound, value: next }
			if (timer) clearTimeout(timer)
			timer = setTimeout(flushStorage, WRITE_MS)
		}
	}
	return next
}
