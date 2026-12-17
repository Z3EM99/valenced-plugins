/*
 * Part of Platform Spoof, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Forked from k1ng0p's Platform Spoof (GPL-3.0), changed 2026-12-18: the plugin
 * no longer reconnects the gateway at all. It only rewrites the IDENTIFY the
 * client sends by itself, so signing in and the session are left alone.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { after, before } from '@valenced/patcher'
import SettingsComponent from './settings'
import type { JsonStorage } from '@valenced/json-storage'

const DEBUG: boolean = false

export const Platforms = ['off', 'desktop', 'web', 'meta', 'console'] as const
export type Platform = (typeof Platforms)[number]
export const DefaultPlatform: Platform = 'off'

export interface Settings {
	platform: Platform
}

/** Gateway IDENTIFY properties that make Discord show each client icon. */
const SpoofedProperties: Record<
	Exclude<Platform, 'off'>,
	{ browser: string }
> = {
	desktop: { browser: 'Discord Client' },
	web: { browser: 'Chrome' },
	meta: { browser: 'Discord VR' },
	console: { browser: 'Discord Embedded' },
}

const IdentifyOp = 2

interface Transport {
	readyState: number
	send(data: unknown): void
}

interface GatewaySocket {
	webSocket?: Transport
	sessionId: string | null
	send(op: number, data: unknown, flag?: unknown): void
	handleIdentify(...args: unknown[]): unknown
}

interface SocketModule {
	getSocket(): GatewaySocket | null
	isConnected(): boolean
}

interface IdentifyPayload {
	properties?: Record<string, unknown>
}

type Timer = ReturnType<typeof setTimeout>

let storage: JsonStorage<Settings> | undefined
let reportError: (error: unknown) => void
let socketModule: SocketModule | undefined
let patchedSocket: GatewaySocket | undefined
let unpatchSocket: (() => void) | undefined
let transportErrorReported = false
const transportPatches = new Map<Transport, () => void>()
const timers = new Set<Timer>()

const getSocket = () => socketModule?.getSocket() ?? null
const getPlatform = (): Platform => storage?.cache?.platform ?? DefaultPlatform

function later(fn: () => void, ms: number) {
	const timer = setTimeout(() => {
		timers.delete(timer)
		fn()
	}, ms)
	timers.add(timer)
	return timer
}

/** Runs `tick` every `everyMs` until it returns true or `maxTries` is reached. */
function poll(everyMs: number, maxTries: number, tick: () => boolean | void) {
	let tries = 0
	const next = () =>
		later(() => {
			if (tick() || ++tries >= maxTries) return
			next()
		}, everyMs)
	next()
}

function applySpoof(payload: IdentifyPayload | undefined) {
	const platform = getPlatform()
	if (platform === 'off' || !payload?.properties) return false
	Object.assign(payload.properties, SpoofedProperties[platform])
	return true
}

/**
 * The transport carries every gateway frame. Everything that is not the client's
 * own IDENTIFY is handed back exactly as it arrived, so no other frame changes.
 */
function patchTransport(socket: GatewaySocket) {
	const transport = socket.webSocket
	if (!transport || typeof transport.send !== 'function') return
	if (transportPatches.has(transport)) return

	transportPatches.set(
		transport,
		before(transport, 'send', ([data]) => {
			if (typeof data !== 'string') return [data]
			try {
				const frame = JSON.parse(data)
				if (frame?.op === IdentifyOp && applySpoof(frame.d))
					return [JSON.stringify(frame)]
			} catch (e) {
				if (!transportErrorReported) {
					transportErrorReported = true
					reportError(e)
				}
			}
			return [data]
		}),
	)
}

function unpatchTransports() {
	for (const unpatch of transportPatches.values()) unpatch()
	transportPatches.clear()
}

function patchSocket(socket: GatewaySocket) {
	unpatchSocket?.()
	unpatchTransports()

	const unpatches = [
		before(socket, 'send', args => {
			if (args[0] === IdentifyOp) applySpoof(args[1] as IdentifyPayload)
			return args
		}),
	]
	// Every reconnect opens a new transport that needs patching again.
	if (typeof socket.handleIdentify === 'function')
		unpatches.push(
			after(socket, 'handleIdentify', result => {
				patchTransport(socket)
				return result
			}),
		)

	patchedSocket = socket
	unpatchSocket = () => {
		for (const unpatch of unpatches) unpatch()
	}
	patchTransport(socket)
}

/** Moves the patches over if Discord replaced the gateway socket under us. */
function retargetToLiveSocket(stale: GatewaySocket) {
	const live = getSocket()
	if (!live || live === stale) return false

	if (DEBUG) console.log('[PlatformSpoof] socket instance changed, retargeting')
	patchSocket(live)
	return true
}

function attachToGateway() {
	const attach = () => {
		const socket = getSocket()
		if (!socket) return false
		patchSocket(socket)
		return true
	}
	if (!attach()) poll(50, 150, attach)

	// Discord can swap the socket while it boots: follow it, never touch it.
	let lastSeen: GatewaySocket | null = null
	poll(500, 120, () => {
		const live = getSocket()
		if (!live || live === lastSeen) return
		lastSeen = live
		if (live !== patchedSocket) retargetToLiveSocket(patchedSocket ?? live)
	})
}

function teardown() {
	for (const timer of timers) clearTimeout(timer)
	timers.clear()
	unpatchSocket?.()
	unpatchTransports()
	unpatchSocket = patchedSocket = socketModule = storage = undefined
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: { platform: DefaultPlatform },
	},
	async start({ cleanup, jsonStorage, plugin }) {
		await jsonStorage.get()
		storage = jsonStorage
		reportError = e => plugin.reportError(e)

		cleanup(
			teardown,
			getModules(withProps<SocketModule>('getSocket', 'isConnected'), mod => {
				socketModule = mod
				attachToGateway()
			}),
		)
	},
	SettingsComponent,
})
