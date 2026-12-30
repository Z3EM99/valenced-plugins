/*
 * Part of Console Test, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * asWebClient: the opt-in that makes the requests a snippet sends look like
 * they came from Discord's browser client instead of the phone app.
 *
 * It is off unless a snippet turns it on, and it lasts only for that run. It
 * works at the transport, not inside Discord's HTTP class: every request a
 * snippet makes goes out through XMLHttpRequest or fetch, so the two headers
 * are set there, after whatever the app set, which means ours win whatever
 * order the app merges in. Nothing else about the request is touched.
 *
 * What it cannot do: requests the native half of the app makes never pass
 * through JavaScript, so they keep the app's identity.
 */

import { instead } from '@valenced/patcher'
import { moduleValues } from './shims'

type Any = Record<string, any>

const WEB_USER_AGENT =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Base64 without leaning on Buffer or btoa, either of which may be missing. */
function base64(text: string): string {
	let out = ''
	try {
		const bytes: number[] = []
		for (let index = 0; index < text.length; index++) {
			let code = text.charCodeAt(index)
			if (code < 0x80) bytes.push(code)
			else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
			else if (code < 0xd800 || code >= 0xe000) {
				bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
			} else {
				index++
				code = 0x10000 + (((code & 0x3ff) << 10) | (text.charCodeAt(index) & 0x3ff))
				bytes.push(
					0xf0 | (code >> 18),
					0x80 | ((code >> 12) & 0x3f),
					0x80 | ((code >> 6) & 0x3f),
					0x80 | (code & 0x3f),
				)
			}
		}
		for (let index = 0; index < bytes.length; index += 3) {
			const a = bytes[index]
			const b = bytes[index + 1]
			const c = bytes[index + 2]
			const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
			out += ALPHABET[(triple >> 18) & 63]
			out += ALPHABET[(triple >> 12) & 63]
			out += b === undefined ? '=' : ALPHABET[(triple >> 6) & 63]
			out += c === undefined ? '=' : ALPHABET[triple & 63]
		}
	} catch {}
	return out
}

function fromBase64(text: string): string {
	let out = ''
	try {
		const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
		const bytes: number[] = []
		for (let index = 0; index < clean.length; index += 4) {
			const chunk = clean.slice(index, index + 4)
			const values = [0, 1, 2, 3].map(offset =>
				chunk[offset] === undefined ? -1 : ALPHABET.indexOf(chunk[offset]),
			)
			const triple =
				((values[0] & 63) << 18) | ((values[1] & 63) << 12) | ((values[2] & 63) << 6) | (values[3] & 63)
			bytes.push((triple >> 16) & 255)
			if (values[2] >= 0) bytes.push((triple >> 8) & 255)
			if (values[3] >= 0) bytes.push(triple & 255)
		}
		for (const byte of bytes) out += String.fromCharCode(byte)
	} catch {}
	return out
}

/** The app's own super properties, when a module exposes them. */
function appSuperProperties(): Any {
	try {
		for (const exports of moduleValues()) {
			try {
				if (!exports) continue
				if (typeof exports.getSuperProperties === 'function') {
					const value = exports.getSuperProperties()
					if (value && typeof value === 'object') return value as Any
				}
				if (typeof exports.getSuperPropertiesBase64 === 'function') {
					const raw = exports.getSuperPropertiesBase64()
					if (typeof raw === 'string' && raw.length > 0) {
						const parsed = JSON.parse(fromBase64(raw))
						if (parsed && typeof parsed === 'object') return parsed as Any
					}
				}
			} catch {}
		}
	} catch {}
	return {}
}

/** The browser client's X-Super-Properties, base64 of the JSON it sends. */
export function webSuperProperties(): string {
	const app = appSuperProperties()
	const shared = (key: string, fallback: unknown) =>
		app[key] === undefined || app[key] === null ? fallback : app[key]

	const value = {
		os: 'Windows',
		browser: 'Chrome',
		device: '',
		system_locale: shared('system_locale', 'en-US'),
		browser_user_agent: WEB_USER_AGENT,
		browser_version: '131.0.0.0',
		os_version: '10',
		referrer: '',
		referring_domain: '',
		release_channel: shared('release_channel', 'stable'),
		client_build_number: shared('client_build_number', 0),
		client_event_source: null,
	}
	return base64(JSON.stringify(value))
}

export interface WebClientControl {
	toggle: (on?: boolean) => boolean
	restore: () => void
}

export function createWebClient(): WebClientControl {
	let enabled = false
	let installed = false
	let properties = ''
	const stops: Array<() => void> = []

	const current = () => {
		if (!properties) properties = webSuperProperties()
		return properties
	}

	const isSuperProperties = (name: string) => String(name).toLowerCase() === 'x-super-properties'
	const isUserAgent = (name: string) => String(name).toLowerCase() === 'user-agent'

	const install = () => {
		if (installed) return
		installed = true
		try {
			const host = globalThis as Any
			const proto = host.XMLHttpRequest?.prototype
			if (proto && typeof proto.setRequestHeader === 'function') {
				stops.push(
					instead(proto, 'setRequestHeader', function (this: Any, args: unknown[], original: (...params: unknown[]) => unknown) {
						if (!enabled) return Reflect.apply(original, this, args)
						const name = String(args?.[0] ?? '')
						if (isSuperProperties(name)) return Reflect.apply(original, this, [name, current()])
						if (isUserAgent(name)) return Reflect.apply(original, this, [name, WEB_USER_AGENT])
						return Reflect.apply(original, this, args)
					}),
				)
			}
			if (proto && typeof proto.send === 'function') {
				stops.push(
					instead(proto, 'send', function (this: Any, args: unknown[], original: (...params: unknown[]) => unknown) {
						if (enabled) {
							try {
								this.setRequestHeader('X-Super-Properties', current())
								this.setRequestHeader('User-Agent', WEB_USER_AGENT)
							} catch {}
						}
						return Reflect.apply(original, this, args)
					}),
				)
			}
		} catch {}

		try {
			const host = globalThis as Any
			const originalFetch = host.fetch
			if (typeof originalFetch === 'function') {
				host.fetch = function (this: Any, input: Any, init: Any) {
					if (!enabled) return Reflect.apply(originalFetch, this, arguments as unknown as unknown[])
					let next = init
					try {
						next = withWebHeaders(init)
					} catch {}
					return Reflect.apply(originalFetch, this, [input, next])
				}
				stops.push(() => {
					try {
						host.fetch = originalFetch
					} catch {}
				})
			}
		} catch {}
	}

	const withWebHeaders = (init: Any) => {
		const next = { ...(init ?? {}) }
		const headers = next.headers
		if (headers && typeof headers.set === 'function') {
			try {
				headers.set('X-Super-Properties', current())
				headers.set('User-Agent', WEB_USER_AGENT)
			} catch {}
			next.headers = headers
			return next
		}
		const merged: Any = { ...(headers ?? {}) }
		for (const key of Object.keys(merged)) {
			if (isSuperProperties(key)) delete merged[key]
			if (isUserAgent(key)) delete merged[key]
		}
		merged['X-Super-Properties'] = current()
		merged['User-Agent'] = WEB_USER_AGENT
		next.headers = merged
		return next
	}

	const restore = () => {
		enabled = false
		for (const stop of stops.splice(0, stops.length)) {
			try {
				stop()
			} catch {}
		}
		installed = false
		properties = ''
	}

	return {
		toggle(on?: boolean) {
			if (on === undefined) return enabled
			if (on) {
				install()
				enabled = true
				return true
			}
			enabled = false
			return false
		},
		restore,
	}
}
