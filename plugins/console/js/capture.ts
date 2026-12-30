/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Where the lines come from. Every path here is a patch on something the app
 * already calls, so nothing in Discord changes except that a copy of what went
 * past is kept in the buffer. Every patch is installed inside its own try and
 * every callback inside another: a console that breaks the app would be worse
 * than no console at all.
 *
 * What cannot be seen, and is not pretended: requests made by the native half
 * of the app never reach JavaScript, so they never reach this page.
 */

import { onAnyFluxEventDispatched } from '@valenced/discord/flux'
import { instead } from '@valenced/patcher'
import { push as pushEntry } from './buffer'
import type { NetDetail } from './buffer'
import { mark } from './log'

let captured = 0

/** Every line, plus a note now and then so the log shows capture is alive. */
function push(kind: string, level: string, text: string, extra?: { stack?: string; detail?: string; net?: NetDetail }): void {
	captured++
	if (captured <= 10 || captured % 100 === 0) {
		try {
			mark(`capture: ${kind} #${captured}`)
		} catch {}
	}
	pushEntry(kind as never, level, text, extra)
}
import { headerValue, redact, redactUrl } from './redact'

type Any = Record<string, any>

let live = true
let started = false
/** Whether headers, bodies and responses are kept. Off by default. */
let details = false

export function setDetails(next: boolean): void {
	details = !!next
}
const liveListeners = new Set<() => void>()

export function isLive(): boolean {
	return live
}

export function subscribeLive(listener: () => void): () => void {
	liveListeners.add(listener)
	return () => {
		liveListeners.delete(listener)
	}
}

export function setLive(next: boolean): void {
	live = !!next
	for (const listener of [...liveListeners]) {
		try {
			listener()
		} catch {}
	}
}

function now(): number {
	try {
		return Date.now()
	} catch {
		return 0
	}
}

/** A clock reading for the feed: 13:41:07. */
export function clock(at: number): string {
	try {
		const date = new Date(at)
		const two = (value: number) => String(value).padStart(2, '0')
		return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
	} catch {
		return '--:--:--'
	}
}

/** Anything at all, as one short readable line. */
export function describe(value: unknown, depth = 0): string {
	try {
		if (value === null) return 'null'
		if (value === undefined) return 'undefined'
		const type = typeof value
		if (type === 'string') return value as string
		if (type === 'number' || type === 'boolean' || type === 'bigint') return String(value)
		if (type === 'symbol') return String(value)
		if (type === 'function') {
			const name = (value as Any).name
			return `[Function ${name || 'anonymous'}]`
		}
		if (type === 'object') {
			if (value instanceof Error) return `${value.name}: ${value.message}`
			if (depth > 1) return '…'
			if (Array.isArray(value)) {
				const head = value.slice(0, 12).map(item => describe(item, depth + 1))
				return `[${head.join(', ')}${value.length > 12 ? ', …' : ''}]`
			}
			const keys = Object.keys(value as Any)
			const head = keys.slice(0, 12).map(key => {
				try {
					return `${key}: ${describe((value as Any)[key], depth + 1)}`
				} catch {
					return `${key}: [unreadable]`
				}
			})
			return `{${head.join(', ')}${keys.length > 12 ? ', …' : ''}}`
		}
		return String(value)
	} catch {
		return '[unprintable]'
	}
}

function stackOf(error: unknown): string | undefined {
	try {
		const stack = (error as Any)?.stack
		return typeof stack === 'string' && stack.length > 0 ? redact(stack) : undefined
	} catch {
		return undefined
	}
}

function messageOf(error: unknown): string {
	try {
		if (error instanceof Error) return `${error.name}: ${error.message}`
	} catch {}
	return describe(error)
}

/** Lines the console patches have just recorded, so the hook below does not record them twice. */
const claimed = new Map<string, number>()

function claim(text: string): boolean {
	const at = now()
	const previous = claimed.get(text)
	claimed.set(text, at)
	if (claimed.size > 200) {
		for (const [key, when] of claimed) {
			if (at - when > 5000) claimed.delete(key)
		}
	}
	return previous === undefined || at - previous > 250
}

function recordLog(level: string, text: string): void {
	if (!live) return
	try {
		push('log', level, redact(text))
	} catch {}
}

function recordError(where: string, error: unknown): void {
	if (!live) return
	try {
		const message = messageOf(error)
		push('error', 'error', redact(`${where}: ${message}`), { stack: stackOf(error) })
	} catch {}
}

function nativeLevel(value: unknown): string {
	if (value === 1) return 'warn'
	if (value === 2) return 'error'
	return 'log'
}

/** console.log and the rest, with the arguments still separate. */
function patchConsole(cleanup: (fn: () => unknown) => unknown): void {
	const host = console as Any
	const methods: Array<[string, string]> = [
		['log', 'log'],
		['info', 'info'],
		['warn', 'warn'],
		['error', 'error'],
		['debug', 'debug'],
	]
	for (const [method, level] of methods) {
		try {
			if (typeof host[method] !== 'function') continue
			cleanup(
				instead(host, method, function (args: unknown[], original: (...params: unknown[]) => unknown) {
					try {
						const text = args.map(item => describe(item)).join(' ')
						claimed.set(text, now())
						recordLog(level, text)
					} catch {}
					return Reflect.apply(original, console, args)
				}),
			)
		} catch {}
	}
}

/**
 * The one funnel every console line in the app goes through, Discord's own
 * included. Patching it catches what the console methods above never see.
 */
function patchNativeHook(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		if (typeof host.nativeLoggingHook !== 'function') return
		cleanup(
			instead(host, 'nativeLoggingHook', function (args: unknown[], original: (...params: unknown[]) => unknown) {
				try {
					const text = String(args?.[0] ?? '')
					if (text && claim(text)) recordLog(nativeLevel(args?.[1]), text)
				} catch {}
				return Reflect.apply(original, host, args)
			}),
		)
	} catch {}
}

/** A promise nobody caught. */
function patchRejections(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = Promise as Any
		if (typeof host._m !== 'function') return
		cleanup(
			instead(host, '_m', function (args: unknown[], original: (...params: unknown[]) => unknown) {
				try {
					recordError('Unhandled promise rejection', args?.[1])
				} catch {}
				return Reflect.apply(original, Promise, args)
			}),
		)
	} catch {}
}

/** What React Native's own error handler would have shown in LogBox. */
function patchErrorHandler(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		const errorUtils = host.ErrorUtils
		if (
			!errorUtils ||
			typeof errorUtils.getGlobalHandler !== 'function' ||
			typeof errorUtils.setGlobalHandler !== 'function'
		) {
			return
		}
		const previous = errorUtils.getGlobalHandler()
		errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
			try {
				recordError(isFatal ? 'Fatal error' : 'Error', error)
			} catch {}
			try {
				if (typeof previous === 'function') previous(error, isFatal)
			} catch {}
		})
		cleanup(() => {
			try {
				errorUtils.setGlobalHandler(previous)
			} catch {}
		})
	} catch {}
}

/** Every event Discord's dispatcher sends. */
function patchFlux(cleanup: (fn: () => unknown) => unknown): void {
	try {
		cleanup(
			onAnyFluxEventDispatched(payload => {
				try {
					if (live) {
						const type = String((payload as Any)?.type ?? 'event')
						push('event', 'event', redact(type), { detail: shapeOf(payload) })
					}
				} catch {}
				// The event must go on to Discord untouched.
				return payload
			}),
		)
	} catch {}
}

/** The keys an event carries, not the payload itself: ids and content stay out of the page. */
function shapeOf(payload: unknown): string {
	try {
		if (!payload || typeof payload !== 'object') return ''
		const keys = Object.keys(payload as Any)
			.filter(key => key !== 'type')
			.slice(0, 6)
		return keys.length > 0 ? keys.join(', ') : ''
	} catch {
		return ''
	}
}

/** A body or a response, cut to something the buffer can hold. */
const BODY_LIMIT = 4000
/** Above this a body is not copied at all: it is not worth stalling the app for. */
const BODY_SKIP = 120000

function clip(value: unknown, limit = BODY_LIMIT): string | undefined {
	try {
		if (value === undefined || value === null) return undefined
		const text = typeof value === 'string' ? value : describe(value)
		if (text.length === 0) return undefined
		return text.length > limit ? `${text.slice(0, limit)} … [${text.length} chars]` : text
	} catch {
		return undefined
	}
}

function headerPairs(headers: unknown): Array<[string, string]> {
	const pairs: Array<[string, string]> = []
	try {
		if (!headers) return pairs
		if (typeof (headers as Any).forEach === 'function' && typeof (headers as Any).get === 'function') {
			;(headers as Any).forEach((value: unknown, name: unknown) => {
				pairs.push([String(name), headerValue(String(name), String(value))])
			})
			return pairs
		}
		if (typeof headers === 'string') {
			for (const line of headers.split(/\r?\n/)) {
				const at = line.indexOf(':')
				if (at <= 0) continue
				const name = line.slice(0, at).trim()
				pairs.push([name, headerValue(name, line.slice(at + 1).trim())])
			}
			return pairs
		}
		if (typeof headers === 'object') {
			for (const key of Object.keys(headers as Any)) {
				pairs.push([key, headerValue(key, String((headers as Any)[key]))])
			}
		}
	} catch {}
	return pairs
}

function requestBodyOf(body: unknown): string | undefined {
	try {
		if (body === undefined || body === null) return undefined
		if (typeof body === 'string' && body.length > BODY_SKIP) return `[${body.length} chars, not kept]`
		return clip(body)
	} catch {
		return undefined
	}
}

/** Requests that pass through JavaScript. */
function patchNetwork(cleanup: (fn: () => unknown) => unknown): void {
	patchXhr(cleanup)
	patchFetch(cleanup)
	patchWebSocket(cleanup)
}

function patchXhr(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		const Xhr = host.XMLHttpRequest
		if (typeof Xhr !== 'function' || !Xhr.prototype) return
		const proto = Xhr.prototype
		const info = new WeakMap<
			object,
			{ label: string; at: number; method: string; url: string; headers: Array<[string, string]>; body?: string }
		>()

		if (typeof proto.open === 'function') {
			cleanup(
				instead(proto, 'open', function (this: Any, args: unknown[], original: (...params: unknown[]) => unknown) {
					try {
						const method = String(args?.[0] ?? 'GET').toUpperCase()
						const url = String(args?.[1] ?? '')
						info.set(this, {
							label: `${method} ${redactUrl(url)}`,
							at: now(),
							method,
							url: redactUrl(url),
							headers: [],
						})
					} catch {}
					return Reflect.apply(original, this, args)
				}),
			)
		}

		if (typeof proto.setRequestHeader === 'function') {
			cleanup(
				instead(proto, 'setRequestHeader', function (this: Any, args: unknown[], original: (...params: unknown[]) => unknown) {
					try {
						const request = info.get(this)
						if (request) {
							const name = String(args?.[0] ?? '')
							request.headers.push([name, headerValue(name, String(args?.[1] ?? ''))])
						}
					} catch {}
					return Reflect.apply(original, this, args)
				}),
			)
		}

		if (typeof proto.send === 'function') {
			cleanup(
				instead(proto, 'send', function (this: Any, args: unknown[], original: (...params: unknown[]) => unknown) {
					try {
						const request = info.get(this)
						if (request) {
							request.body = requestBodyOf(args?.[0])
							if (typeof this.addEventListener === 'function') {
								this.addEventListener('loadend', () => {
									try {
										if (!live) return
										const status = Number(this.status) || 0
										const spent = now() - request.at
										const detail: NetDetail | undefined = details
											? {
													method: request.method,
													url: request.url,
													requestHeaders: request.headers,
													requestBody: request.body,
													status: status || 'failed',
													statusText: typeof this.statusText === 'string' ? this.statusText : undefined,
													responseHeaders: headerPairs(
														typeof this.getAllResponseHeaders === 'function'
															? this.getAllResponseHeaders()
															: undefined,
													),
													responseBody:
														typeof this.responseText === 'string' && this.responseText.length > BODY_SKIP
															? `[${this.responseText.length} chars, not kept]`
															: clip(this.responseText),
													ms: spent,
												}
											: undefined
										push('net', 'net', request.label, {
											detail: `${status || 'failed'} · ${spent} ms`,
											net: detail,
										})
									} catch {}
								})
							}
						}
					} catch {}
					return Reflect.apply(original, this, args)
				}),
			)
		}
	} catch {}
}

function patchFetch(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		const original = host.fetch
		if (typeof original !== 'function') return

		host.fetch = function (this: Any, input: Any, init: Any) {
			let label = 'GET'
			const at = now()
			let method = 'GET'
			let url = ''
			let headers: Array<[string, string]> = []
			let body: string | undefined

			try {
				method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
				url = redactUrl(typeof input === 'string' ? input : String(input?.url ?? ''))
				label = `${method} ${url}`
				if (details) {
					headers = headerPairs(init?.headers ?? input?.headers)
					body = requestBodyOf(init?.body)
				}
			} catch {}

			const details = (
				status: unknown,
				statusText: unknown,
				responseHeaders: Array<[string, string]>,
				responseBody?: string,
			): NetDetail => ({
				method,
				url,
				requestHeaders: headers,
				requestBody: body,
				status: Number(status) || (status === undefined ? 'failed' : String(status)),
				statusText: typeof statusText === 'string' ? statusText : undefined,
				responseHeaders,
				responseBody,
				ms: now() - at,
			})

			let result: Any
			try {
				result = Reflect.apply(original, this, arguments as unknown as unknown[])
			} catch (error) {
				try {
					if (live) {
						push('net', 'net', label, {
							detail: `failed · ${describe(error)}`,
							net: details('failed', undefined, []),
						})
					}
				} catch {}
				throw error
			}

			try {
				if (result && typeof result.then === 'function') {
					return result.then(
						(response: Any) => {
							try {
								if (!live) return response
								const responseHeaders = headerPairs(response?.headers)
								const finish = (text?: string) => {
									try {
										push('net', 'net', label, {
											detail: `${Number(response?.status) || 'ok'} · ${now() - at} ms`,
											net: details(response?.status, response?.statusText, responseHeaders, text),
										})
									} catch {}
								}
								try {
									if (!details) {
										finish(undefined)
										return response
									}
									// Only text responses, and only small ones: reading every
									// body would cost the app more than the line is worth.
									const type = String(responseHeaders.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '')
									const size = Number(responseHeaders.find(([name]) => name.toLowerCase() === 'content-length')?.[1] ?? 0)
									const textual = type === '' || /json|text|javascript|xml|form-urlencoded/i.test(type)
									const copy =
										textual && (!size || size <= BODY_SKIP) && typeof response?.clone === 'function'
											? response.clone()
											: undefined
									if (copy && typeof copy.text === 'function') {
										copy
											.text()
											.then((text: string) => finish(clip(text)))
											.catch(() => finish(undefined))
										return response
									}
								} catch {}
								finish(undefined)
							} catch {}
							return response
						},
						(error: unknown) => {
							try {
								if (live) {
									push('net', 'net', label, {
										detail: `failed · ${describe(error)}`,
										net: details('failed', undefined, []),
									})
								}
							} catch {}
							throw error
						},
					)
				}
			} catch {}
			return result
		}

		cleanup(() => {
			try {
				host.fetch = original
			} catch {}
		})
	} catch {}
}

function patchWebSocket(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		const Original = host.WebSocket
		if (typeof Original !== 'function') return

		const Wrapped = function (this: Any, url: unknown, protocols?: unknown) {
			const socket =
				protocols === undefined ? new Original(url) : new Original(url, protocols)
			try {
				const label = `WS ${redactUrl(String(url))}`
				if (live) push('net', 'net', label, { detail: 'opening' })
				if (typeof socket?.addEventListener === 'function') {
					socket.addEventListener('open', () => {
						try {
							if (live) push('net', 'net', label, { detail: 'open' })
						} catch {}
					})
					socket.addEventListener('close', () => {
						try {
							if (live) push('net', 'net', label, { detail: 'closed' })
						} catch {}
					})
				}
			} catch {}
			return socket
		}
		Wrapped.prototype = Original.prototype
		try {
			Object.setPrototypeOf(Wrapped, Original)
		} catch {}

		host.WebSocket = Wrapped
		cleanup(() => {
			try {
				host.WebSocket = Original
			} catch {}
		})
	} catch {}
}

/** Installs every path once. Each one that fails is simply absent. */
export function startCapture(cleanup: (fn: () => unknown) => unknown): void {
	if (started) return
	started = true
	patchConsole(cleanup)
	patchNativeHook(cleanup)
	patchRejections(cleanup)
	patchErrorHandler(cleanup)
	patchFlux(cleanup)
	patchNetwork(cleanup)
}
