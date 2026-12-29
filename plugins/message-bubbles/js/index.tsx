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
import { clearStyle, logStyle, pushStyle } from './native'
import { bind, DEFAULTS, settings } from './store'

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

export default plugin({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start(this: any, api: any) {
		const { cleanup, jsonStorage } = api ?? {}
		bind(jsonStorage)
		log(`Message Bubbles ${runningVersion(api, this)} started`)

		try {
			const missing = missingRuntime()
			if (missing.length > 0) log(`runtime missing: ${missing.join(', ')}`)
		} catch (error) {
			noteError('runtime check', error)
		}

		const current = settings()
		log(current.bubbleOn === false ? 'bubble: off' : 'bubble: on, sent to the jar')
		pushStyle(current, true)
		logStyle(current)

		cleanup(() => {
			bind(null)
			clearStyle()
		})
	},
	SettingsComponent,
})
