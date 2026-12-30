/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * The settings, with no React and no runtime beyond the log line a failed write
 * needs, so a harness can drive every decision without a phone.
 */

import { noteError } from './log'

/** How a sent expression is wrapped: a hyperlink with its name, or the bare URL. */
export type Hyperlink = 'name' | 'plain' | 'invisible'

export interface Settings {
	/** Show an emoji link in chat as the emoji itself. */
	emojis: boolean
	/** Show a sticker link in chat as the sticker itself. */
	stickers: boolean
	/** Let the emoji picker give out emojis the account cannot use, sent as links. */
	sendEmojis: boolean
	/** Let the sticker picker give out stickers the account cannot use, sent as links. */
	sendStickers: boolean
	/** What a sent expression looks like to everyone else. */
	hyperlink: Hyperlink
}

export const DEFAULTS: Settings = {
	emojis: true,
	stickers: true,
	sendEmojis: true,
	sendStickers: true,
	hyperlink: 'name',
}

type Storage = {
	cache?: Settings
	loaded?: boolean
	set?: (value: Settings, replace?: boolean) => Promise<void> | void
}

let bound: Storage | null = null
let waiting: { storage: Storage; value: Settings } | null = null
let timer: ReturnType<typeof setTimeout> | null = null

/** A slider drag is a change per frame; one write a quarter second later folds it. */
const WRITE_MS = 250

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

export function bind(storage: Storage | null): void {
	if (bound && bound !== storage) flushStorage()
	bound = storage
}

export function settings(): Settings {
	const cache = bound?.cache
	if (!cache) return { ...DEFAULTS }
	return { ...DEFAULTS, ...cache }
}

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
