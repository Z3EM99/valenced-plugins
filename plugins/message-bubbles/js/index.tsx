/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/*
 * Message Bubbles.
 *
 * The plugin adds one layer to a message: a rounded, see-through shape behind the
 * message's own text, with the avatar and the name left exactly where Discord draws
 * them. It owns the bubble's background, corner radius, transparency and border, and
 * it never writes a message's text colour - Role Text Color owns that, and two
 * plugins setting the same field would fight without saying so.
 *
 * The bubble is painted on the Android side, by the jar beside this script: this
 * client draws no per-message view in JavaScript, so there is nothing here to walk
 * and nothing to hook. All this half does is hand the jar the style once at start,
 * hand it again whenever a setting changes, and take it off when the plugin stops.
 *
 * It also keeps no timer. 1.2.19 re-sent the style when the signed-in user finally
 * answered, about five seconds in, and the jar repainted every visible row for it:
 * that re-send is what made his rows look wrong for five seconds after opening a
 * chat. One colour for every bubble means there is nothing to wait for.
 */

import { log, noteError } from './log'
import SettingsComponent from './settings'
import { missingRuntime } from './runtime'
import { cancelPush, clearStyle, logStatus, logStyle, pushStyle } from './native'
import { attachRows, detachRows, rowCounts } from './rows'
import { bind, DEFAULTS, flushStorage, settings } from './store'

declare const plugin: any
declare const __MESSAGE_BUBBLES_VERSION__: string

/** The client's own version formatter, when it has one. */
function clientVersionText(value: any): string | null {
	try {
		const utils = (globalThis as any).valenced?.plugins?.utils
		const format = utils?.formatVersion
		if (typeof format === 'function') {
			const text = format(value)
			if (typeof text === 'string' && text.trim()) return text.trim()
		}
	} catch {
		// No formatter, or it did not like the value: fall through to our own.
	}
	return null
}

/** A version in any of the shapes the client uses, as text. */
function versionText(value: any): string | null {
	if (value == null) return null
	if (typeof value === 'string') return value.trim() || null
	if (typeof value === 'number') return String(value)
	if (Array.isArray(value)) return value.length > 0 ? value.join('.') : null
	if (typeof value !== 'object') return null

	const formatted = clientVersionText(value)
	if (formatted) return formatted

	if (Array.isArray(value.nums)) {
		const numbers = value.nums.join('.')
		if (!numbers) return null
		return value.label ? `${numbers}-${value.label}` : numbers
	}
	if (typeof value.version === 'string') return value.version.trim() || null
	if (typeof value.major === 'number') {
		return [value.major, value.minor ?? 0, value.patch ?? 0].join('.')
	}
	return null
}

/**
 * The version this build is running as.
 *
 * Two sources, in order. First the manifest the client loaded: the only thing that
 * knows which build is actually installed. It hands it over as an object - the
 * client's PluginVersion is `{ nums: [1, 2, 3] }`, not a string. Second, the version
 * this script was built from, baked in from the same manifest.json by build.mjs, so a
 * real install can never fail to name its build.
 */
function runningVersion(api: any, self: any): string {
	const manifest = api?.plugin?.manifest
	const candidates = [
		manifest?.version,
		api?.unscoped?.plugin?.manifest?.version,
		api?.manifest?.version,
		self?.manifest?.version,
		api?.plugin?.version,
		api?.version,
	]

	for (const candidate of candidates) {
		try {
			const text = versionText(candidate)
			if (text) return text
		} catch {
			// A manifest that refuses to be read is not a reason to stop starting.
		}
	}

	return __MESSAGE_BUBBLES_VERSION__ || 'version unknown'
}

/**
 * Whether the client started this plugin after its own startup, which is what
 * happens when he has just turned it on. On a late start the chat is already
 * drawn, so the rows on screen were bound before the style reached the jar, and
 * the jar only dresses a row at a bind. The start line says which it was.
 */
function startedLate(self: any, api: any): boolean {
	try {
		return (self?.startedLate ?? api?.plugin?.startedLate) === true
	} catch {
		return false
	}
}

/**
 * Asks for the reload that a start after the client's own needs.
 *
 * When the client starts a plugin after its startup it is because someone has just
 * turned it on, and it marks that start late. That is the one moment a reload is
 * worth asking for: every row on screen was drawn before the jar was there, and the
 * jar only reaches a row when Discord builds it. The client has its own flow for
 * exactly this - plugin.requireReload() flags the plugin, and the client raises its
 * own "Reload Required" alert, naming the plugin, with Reload and Not now - so this
 * asks through that and draws no prompt of its own. The flag is set once and stays
 * until the reload, so the ask cannot repeat however often the screen is opened, and
 * a launch start never asks: nothing is waiting for it there.
 */
function askForReload(self: any, api: any): void {
	if (!startedLate(self, api)) return

	try {
		const owner = typeof self?.requireReload === 'function' ? self : api?.plugin
		const ask = owner?.requireReload
		if (typeof ask !== 'function') {
			log('reload: this client has no reload flow, so none was asked for')
			return
		}
		ask.call(owner)
		log('reload: asked the client for one, because this start came after its own')
	} catch (error) {
		noteError('reload', error)
	}
}

/**
 * How long after start the style is pushed a second time.
 *
 * The jar dresses a row at a bind and skips a bind whose text is not final yet,
 * because dressing it then would blank the row. A row it skipped has no second
 * chance inside the jar, so it waits for Discord to bind it again, which on his
 * phone took two to ten seconds. This second push asks the jar to look at the
 * rows it holds once more, which is a background change only: the jar sets no
 * padding and asks for no layout on a re-dress. The jar side can retire it with
 * a retry of its own on the next draw, and then this goes.
 */
const REDRESS_MS = 900

export default plugin({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start(this: any, api: any) {
		const { cleanup, jsonStorage } = api ?? {}
		bind(jsonStorage)
		log(
			`Message Bubbles ${runningVersion(api, this)} started${startedLate(this, api) ? ' late' : ''}`,
		)

		// The one thing a late start needs from the client: its own reload prompt.
		askForReload(this, api)

		try {
			const missing = missingRuntime()
			if (missing.length > 0) log(`runtime missing: ${missing.join(', ')}`)
		} catch (error) {
			noteError('runtime check', error)
		}

		const current = settings()
		log(current.bubbleOn === false ? 'bubble: off' : 'bubble: on, sent to the jar')
		pushStyle(current, true)
		// The jar's own count of what it has seen and dressed, right after the push.
		logStatus()
		logStyle(current)

		// A storage that is still reading its file when the plugin starts: the push above
		// carried the defaults, so the style goes out again the moment the saved one is in
		// hand. Without this a cold start could paint the default colour on every row until
		// he touched a setting, which looks exactly like the style not being saved at all.
		const storage: any = jsonStorage
		if (storage && storage.loaded === false && typeof storage.get === 'function') {
			Promise.resolve(storage.get())
				.then(() => {
					pushStyle(settings(), false)
					log('storage: loaded after start, so the style was sent again')
				})
				.catch((error: unknown) => noteError('storage load', error))
		}

		// Every message row the client makes is noted for the jar, so a bubble does
		// not depend on the jar guessing which rows are messages.
		attachRows(cleanup)

		// One more look at the rows that were on screen before the style arrived.
		// A change push, so the jar re-dresses what it holds; the first push stays
		// the only one marked initial, so nothing is forced to re-measure.
		const redress = setTimeout(() => {
			try {
				pushStyle(settings(), false)
			} catch (error) {
				noteError('redress', error)
			}
		}, REDRESS_MS)

		cleanup(() => {
			clearTimeout(redress)
			// A push still waiting for its frame must not reach a jar that is being cleared.
			cancelPush()
			detachRows()
			// Whatever the last change still owes the file goes out before the storage is
			// let go, so a stop right after a tap cannot lose it.
			flushStorage()
			bind(null)
			clearStyle()
		})
	},
	SettingsComponent,
})
