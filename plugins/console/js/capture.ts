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
import { log } from './log'

let captured = 0

function push(kind: string, level: string, text: string, extra?: { stack?: string; detail?: string; net?: NetDetail }): void {
	captured++
	pushEntry(kind as never, level, text, extra)
}
import { headerValue, redact, redactUrl } from './redact'

type Any = Record<string, any>

let live = true
let started = false
/** Whether the request wrappers exist at all. Off until he asks for them. */
let details = false
/** Takes the request wrappers back out, when they are in. */
let networkOff: (() => void) | null = null
let skippedVoice = 0

/**
 * Puts the XHR and fetch wrappers in. Nothing on the request path is touched
 * while this has not run: with the switch off the app's own fetch and
 * XMLHttpRequest are the ones it started with.
 */
function installNetwork(): void {
	if (networkOff) return
	const undos: Array<() => unknown> = []
	const record = (undo: () => unknown) => {
		undos.push(undo)
		return undo
	}
	try {
		patchXhr(record)
	} catch {}
	try {
		patchFetch(record)
	} catch {}
	networkOff = () => {
		for (const undo of undos.reverse()) {
			try {
				undo()
			} catch {}
		}
		undos.length = 0
	}
	log('capture: request details on, voice and RTC requests left alone')
}

/** Takes the wrappers back out, leaving the app's own request functions. */
export function removeNetwork(): void {
	try {
		networkOff?.()
	} catch {}
	networkOff = null
}

/** The switch: on installs the request wrappers, off takes them out again. */
export function setDetails(next: boolean): void {
	const wanted = !!next
	if (wanted === details) return
	details = wanted
	if (details) installNetwork()
	else removeNetwork()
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

/** A body, cut to something the buffer can hold. */
const BODY_LIMIT = 4000
/** Above this a request body is not copied at all. */
const BODY_SKIP = 4000
/** Above this a response is not copied at all: reading it costs more than the line is worth. */
const RESPONSE_SKIP = 32000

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

/** The response text, but only when it is small enough to be worth reading. */
function smallResponse(source: Any): string | undefined {
	try {
		const text = source?.responseText
		if (typeof text !== 'string' || text.length === 0) return undefined
		if (text.length > RESPONSE_SKIP) return `[${text.length} chars, not kept]`
		return clip(text)
	} catch {
		return undefined
	}
}

/**
 * Voice and RTC traffic is left completely alone. A join goes through the RTC
 * gateway and its signalling, and anything sitting in that path - a wrapped
 * socket, a promise of ours, a body read - can hold the join on loading. The
 * console shows nothing for these requests, and that is the point.
 */
function offLimits(url: string): boolean {
	try {
		const text = String(url).toLowerCase()
		return (
			text.startsWith('ws://') ||
			text.startsWith('wss://') ||
			text.includes('/voice/') ||
			text.includes('rtc') ||
			text.includes('discord.media') ||
			text.includes('gateway.discord.gg')
		)
	} catch {
		return false
	}
}

/** Says once that the voice path was skipped, so the page never looks empty for no reason. */
function noteVoiceSkip(): void {
	skippedVoice++
	if (skippedVoice === 1) log('capture: a voice or RTC request was left alone')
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

function patchXhr(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const host = globalThis as Any
		const Xhr = host.XMLHttpRequest
		if (typeof Xhr !== 'function' || !Xhr.prototype) return
		const proto = Xhr.prototype
		const info = new WeakMap<
			object,
			{
				label: string
				at: number
				method: string
				url: string
				raw: string
				headers: Array<[string, string]>
				body?: string
			}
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
							raw: url,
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
						if (request && offLimits(request.raw)) {
							noteVoiceSkip()
						} else if (request) {
							request.body = requestBodyOf(args?.[0])
							if (typeof this.addEventListener === 'function') {
								this.addEventListener('loadend', () => {
									try {
										if (!live) return
										const target = this
										const status = Number(target.status) || 0
										const spent = now() - request.at
										// The line goes in at once; the body is read on the next
										// turn of the loop, so a big response never holds up the
										// request that just finished.
										setTimeout(() => {
											try {
												if (!live) return
												const net: NetDetail | undefined = details
													? {
															method: request.method,
															url: request.url,
															requestHeaders: request.headers,
															requestBody: request.body,
															status: status || 'failed',
															statusText:
																typeof target.statusText === 'string' ? target.statusText : undefined,
															responseHeaders: headerPairs(
																typeof target.getAllResponseHeaders === 'function'
																	? target.getAllResponseHeaders()
																	: undefined,
															),
															responseBody: smallResponse(target),
															ms: spent,
														}
													: undefined
												push('net', 'net', request.label, {
													detail: `${status || 'failed'} · ${spent} ms`,
													net,
												})
											} catch {}
										}, 0)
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
			let raw = ''
			let headers: Array<[string, string]> = []
			let body: string | undefined

			try {
				method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
				raw = typeof input === 'string' ? input : String(input?.url ?? '')
				url = redactUrl(raw)
				label = `${method} ${url}`
				if (details && !offLimits(raw)) {
					headers = headerPairs(init?.headers ?? input?.headers)
					body = requestBodyOf(init?.body)
				}
			} catch {}

			// The app gets back exactly what fetch gave us: the same promise, the
			// same response. Our line is written beside it, on a timer, and only
			// for requests that are not on the voice path.
			const result = Reflect.apply(original, this, arguments as unknown as unknown[])

			try {
				if (offLimits(raw)) noteVoiceSkip()
				if (!offLimits(raw) && result && typeof result.then === 'function') {
					result.then(
						(response: Any) => {
							try {
								const status = response?.status
								const statusText = response?.statusText
								const responseHeaders = details ? headerPairs(response?.headers) : []
								setTimeout(() => {
									try {
										if (!live) return
										const spent = now() - at
										const net: NetDetail | undefined = details
											? {
													method,
													url,
													requestHeaders: headers,
													requestBody: body,
													status: Number(status) || (status === undefined ? 'failed' : String(status)),
													statusText: typeof statusText === 'string' ? statusText : undefined,
													responseHeaders,
													ms: spent,
												}
											: undefined
										push('net', 'net', label, {
											detail: `${Number(status) || 'failed'} · ${spent} ms`,
											net,
										})
									} catch {}
								}, 0)
							} catch {}
						},
						() => {
							// A failed fetch is the app's business, not ours.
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

/** Installs every path once. Each one that fails is simply absent. */
export function startCapture(cleanup: (fn: () => unknown) => unknown): void {
	if (started) return
	started = true
	patchConsole(cleanup)
	patchNativeHook(cleanup)
	patchRejections(cleanup)
	patchErrorHandler(cleanup)
	patchFlux(cleanup)
}
