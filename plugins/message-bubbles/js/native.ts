/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The half that talks to the jar.
 *
 * This client draws no per-message view in JavaScript - the message list is a
 * native host component - so the bubble is painted on the Android side, where the
 * row's own view exists. The jar hooks the message view and sets a rounded
 * background on the message body; everything here is the two calls it accepts.
 *
 * The call shape is the one every native Valenced plugin uses: a synchronous
 * native method, named by the plugin id, with its arguments in an array.
 */

import { log, noteError, once } from './log'
import { Stores, native } from './runtime'
import { nativeStyle } from './style'
import { type Settings, settings } from './store'

export const SET_STYLE = 'com.z3em99.message-bubbles.setStyle'
export const CLEAR = 'com.z3em99.message-bubbles.clear'
export const MINE_MODE = 'com.z3em99.message-bubbles.mineMode'

/*
 * Who is signed in. The jar cannot see this: it has the message's author, and
 * nothing that says which of them is him. 1.2.9 asked UserStore.getCurrentUser
 * alone and his client did not answer, so every path a Valenced plugin uses is
 * tried here, and the one that answered is named in the log rather than leaving an
 * empty string to be discovered later.
 */
const USER_PATHS: [string, () => any][] = [
	['UserStore.getCurrentUser', () => (Stores as any)?.UserStore?.getCurrentUser?.()],
	['UserStore.getMe', () => (Stores as any)?.UserStore?.getMe?.()],
	[
		'UserStore.getCurrentUserRecord',
		() => (Stores as any)?.UserStore?.getCurrentUserRecord?.(),
	],
	['UserStore.currentUser', () => (Stores as any)?.UserStore?.currentUser],
	[
		'AuthenticationStore.getCurrentUser',
		() => (Stores as any)?.AuthenticationStore?.getCurrentUser?.(),
	],
]

/** The id the last look found, and the path it came from. */
let meId = ''
let meIdFrom = ''
let saidEmptyUser = false

function idOf(value: any): string {
	if (typeof value === 'string') return value
	if (value == null || typeof value !== 'object') return ''
	const id = value.id ?? value.userId ?? value.user_id
	return typeof id === 'string' ? id : ''
}

/** Looks for the signed-in user id down every path, and remembers which answered. */
function resolveMeId(): string {
	for (const [path, read] of USER_PATHS) {
		try {
			const value = read()
			if (value == null) continue
			const id = idOf(value)
			if (id) {
				meId = id
				meIdFrom = path
				return id
			}
			// Something was there but carried no id: say what it did carry, once, so
			// the next build knows which field to read instead of guessing again.
			if (!saidEmptyUser && typeof value === 'object') {
				saidEmptyUser = true
				let keys: string[] = []
				try {
					keys = Object.keys(value).slice(0, 10)
				} catch {
					keys = []
				}
				log(`bubble: meId user without an id from ${path} (keys: ${keys.join(', ') || 'none'})`)
			}
		} catch {
			// This path is not on this build: try the next one.
		}
	}
	meId = ''
	meIdFrom = ''
	return ''
}

/** The id the last look found, or an empty string. */
export function currentMeId(): string {
	return meId
}

/**
 * One line with the two colours that went to the jar and whether it can tell his
 * messages apart yet.
 *
 * "Every bubble is the other people's colour" has two very different causes: the two
 * saved colours are the same, or the jar has no id to compare an author against. One
 * line tells them apart on the next log without a second round of guessing.
 */
export function logColours(current: Settings): void {
	try {
		const style = JSON.parse(nativeStyle(current, meId))
		log(
			`bubble: colours mine ${style.mineColor} others ${style.color}, meId ${style.meId || 'none'}`,
		)
	} catch (error) {
		noteError('colours', error)
	}
}

/** One line saying where the id came from, or that nothing answered. */
export function logMeId(): void {
	log(meId ? `bubble: meId from ${meIdFrom}` : 'bubble: meId not found')
}

/**
 * The client may not know who is signed in when a plugin starts. On 1.2.17 his log
 * showed the id arriving seven seconds in, and the jar draws no bubble at all until
 * it does, so the wait was seven seconds of no bubbles at every start.
 *
 * The store read is synchronous and costs nothing: asking early is safe, it just
 * answers nothing until the client has built its user store. So the first retry is
 * 400 ms in, and the tries keep coming every 600 ms for the first few seconds, then
 * every couple of seconds up to ten, which is the earliest safe retry and a much
 * shorter wait than waiting for the store's own event.
 */
const MEID_DELAYS = [400, 1000, 1600, 2200, 2800, 3400, 4000, 5000, 6500, 8000, 10000]

export function retryMeId(_current?: Settings): void {
	MEID_DELAYS.forEach((delay, index) => {
		try {
			const timer = setTimeout(() => {
				if (meId) return
				try {
					// The settings as they are now, not as they were at start: a colour he
					// picked in the meantime must not be undone by this re-send.
					pushStyle(settings())
				} catch (error) {
					noteError('meId retry', error)
				}
				if (meId) {
					log(`bubble: meId from ${meIdFrom}`)
					// The jar decides mine from this id, so ask it again now that it has
					// one: the answer says whether the branch works or the comparison does
					// not, without a second round of guessing.
					logMineMode()
				} else if (index === MEID_DELAYS.length - 1) log('bubble: meId not found')
			}, delay)
			// Node's timer, in the harness, would otherwise hold the run open.
			if (timer && typeof (timer as any).unref === 'function') (timer as any).unref()
		} catch {
			// No timers: the id stays whatever the first look found.
		}
	})
}

/** The bridge, or null when this build of the client has none. */
function bridge(): any {
	try {
		const call = (native as any)?.callNativeMethodSync
		return typeof call === 'function' ? call : null
	} catch {
		return null
	}
}

/** Sends the current settings to the jar, or clears the bubble when it is off. */
export function pushStyle(current: Settings): void {
	const call = bridge()
	if (!call) {
		once('no bridge', 'no native bridge in this client, so no bubble was sent')
		return
	}

	try {
		if (current.bubbleOn === false) call(CLEAR, [])
		else call(SET_STYLE, [nativeStyle(current, resolveMeId())])
	} catch (error) {
		noteError('native style', error)
	}
}

/** Takes every bubble off the screen and leaves the rows as Discord drew them. */
export function clearStyle(): void {
	const call = bridge()
	if (!call) return
	try {
		call(CLEAR, [])
	} catch (error) {
		noteError('native clear', error)
	}
}

/**
 * One line saying whether the jar can tell his own messages from everyone else's.
 *
 * The jar writes its own "mine:" line on the Android side, where this log cannot
 * see it, so the only way to report it is to ask: a read-only method that returns
 * the mode as a string. A jar without it answers nothing, and the line says
 * unknown rather than leaving the question open.
 */
export function logMineMode(): void {
	const call = bridge()
	if (!call) {
		log('bubble: mine mode unknown')
		return
	}

	try {
		const value = call(MINE_MODE, [])
		const text = typeof value === 'string' ? value.trim() : ''
		log(text ? `bubble: mine mode ${text}` : 'bubble: mine mode unknown')
	} catch {
		log('bubble: mine mode unknown')
	}
}
