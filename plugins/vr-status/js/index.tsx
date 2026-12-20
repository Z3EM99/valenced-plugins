import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { reloadApp } from '@valenced/modules/native/app'
import type { PluginSettingsComponent } from '@valenced/plugins/types'

const Spoof = 'Discord VR'
const Defaults = { enabled: true, askedReload: false }
const MaxLogLines = 400

interface Settings {
	enabled: boolean
	askedReload: boolean
}

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const lines: string[] = []
const capturedSockets: string[] = []

let enabled = Defaults.enabled
let askedReload = false
let hasSpoofed = false
let frameCount = 0
let logged = 0
let patchedCtor: any = null
let originalSend: any = null
let booted = false
let pluginApi: any = null
let storageRef: any = null

function log(message: string) {
	lines.push(`${new Date().toISOString().slice(11, 23)}  ${message}`)
	if (lines.length > MaxLogLines) lines.splice(0, lines.length - MaxLogLines)
}

function buildLog() {
	return [
		'VR Status 1.0.4',
		`enabled: ${enabled}`,
		`spoofed an IDENTIFY: ${hasSpoofed}`,
		`websocket patched: ${!!patchedCtor}`,
		`outbound frames seen: ${frameCount}`,
		`gateway sockets captured: ${capturedSockets.length}`,
		`asked for a reload: ${askedReload}`,
		`spoof: browser and device set to ${Spoof}, os left untouched`,
		'---',
		...lines,
	].join('\n')
}

function hostOf(self: any) {
	try {
		const url = String(self?.url ?? '')
		const match = /^wss?:\/\/([^/?#]+)/.exec(url)
		return match ? match[1] : 'no-url'
	} catch {
		return 'no-url'
	}
}

function preview(text: string) {
	return String(text)
		.slice(0, 70)
		.replace(/[A-Za-z0-9_\-. ]{24,}/g, '<redacted>')
}

function noteFrame(self: any, kind: string, size: number, sample?: string) {
	frameCount++
	if (logged < 30) {
		logged++
		log(`#${frameCount} ${kind} ${size}B ${hostOf(self)} ${sample ?? ''}`)
	}
}

function bytesOf(data: any): Uint8Array | null {
	if (data instanceof ArrayBuffer) return new Uint8Array(data)
	if (ArrayBuffer.isView(data))
		return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
	return null
}

function decodeText(bytes: Uint8Array) {
	try {
		return new TextDecoder('utf-8').decode(bytes)
	} catch {
		return null
	}
}

function spoofPayload(props: any) {
	log(`IDENTIFY before: ${JSON.stringify(props)}`)
	props.browser = Spoof
	props.device = Spoof
	log(`IDENTIFY after: ${JSON.stringify(props)}`)
	hasSpoofed = true
	if (askedReload && storageRef && typeof storageRef.set === 'function') {
		try {
			storageRef.set({ askedReload: false })
		} catch {}
		askedReload = false
	}
}

function rewriteJsonText(text: string) {
	let payload: any
	try {
		payload = JSON.parse(text)
	} catch {
		return null
	}
	if (!payload || payload.op !== 2 || !payload.d || !payload.d.properties) return null
	spoofPayload(payload.d.properties)
	return JSON.stringify(payload)
}

function handle(self: any, original: any, data: any) {
	try {
		if (typeof data === 'string') {
			if (data.includes('"properties"')) {
				const rewritten = rewriteJsonText(data)
				if (rewritten !== null) return original.call(self, rewritten)
			}
			noteFrame(self, 'string', data.length, preview(data))
			return original.call(self, data)
		}

		const bytes = bytesOf(data)
		if (bytes) {
			const text = decodeText(bytes)
			if (text && text.includes('"properties"')) {
				const newText = rewriteJsonText(text)
				if (newText !== null) {
					const encoded = new TextEncoder().encode(newText)
					const out = data instanceof ArrayBuffer ? encoded.buffer : encoded
					return original.call(self, out)
				}
			}
			const head: string[] = []
			for (let i = 0; i < Math.min(6, bytes.length); i++)
				head.push(`0${bytes[i].toString(16)}`.slice(-2))
			noteFrame(self, data.constructor?.name ?? 'binary', bytes.length, head.join(' '))
			return original.call(self, data)
		}

		noteFrame(self, typeof data, 0, String(data?.constructor?.name ?? ''))
		return original.call(self, data)
	} catch (err) {
		log(`send hook error: ${err}`)
		try {
			return original.call(self, data)
		} catch {
			return undefined
		}
	}
}

function patchSend() {
	if (patchedCtor) return true

	const Ctor: any = (globalThis as any).WebSocket
	if (!Ctor?.prototype || typeof Ctor.prototype.send !== 'function') {
		log('no global WebSocket to patch')
		return false
	}

	originalSend = Ctor.prototype.send
	Ctor.prototype.send = function (this: any, data: any) {
		return handle(this, originalSend, data)
	}

	patchedCtor = Ctor
	log('patched WebSocket.prototype.send')
	return true
}

function captureSocket(socket: any) {
	if (!socket || socket.__vrStatusSeen) return
	const host = hostOf(socket)
	if (!host.includes('gateway')) return

	socket.__vrStatusSeen = true
	capturedSockets.push(host)
	log(`gateway socket seen: ${host}`)

	const own = Object.prototype.hasOwnProperty.call(socket, 'send')
	if (own && typeof socket.send === 'function' && socket.send !== originalSend) {
		const original = socket.send
		socket.send = function (this: any, data: any) {
			return handle(this, original, data)
		}
		log("patched the gateway socket's own send")
	}
}

function patchSocketEvents() {
	const Ctor: any = (globalThis as any).WebSocket
	if (!Ctor?.prototype) return
	const proto = Ctor.prototype
	if (proto.__vrStatusEventsHooked) return
	proto.__vrStatusEventsHooked = true

	try {
		const originalAdd = proto.addEventListener
		if (typeof originalAdd === 'function') {
			proto.addEventListener = function (this: any, type: any, listener: any, options: any) {
				try {
					captureSocket(this)
				} catch {}
				return originalAdd.call(this, type, listener, options)
			}
		}
	} catch (err) {
		log(`could not hook addEventListener: ${err}`)
	}

	for (const name of ['onopen', 'onmessage', 'onclose', 'onerror']) {
		try {
			const desc = Object.getOwnPropertyDescriptor(proto, name)
			if (!desc || typeof desc.set !== 'function' || typeof desc.get !== 'function')
				continue

			Object.defineProperty(proto, name, {
				configurable: true,
				enumerable: desc.enumerable,
				get() {
					return desc.get!.call(this)
				},
				set(fn: any) {
					try {
						captureSocket(this)
					} catch {}
					return desc.set!.call(this, fn)
				},
			})
		} catch (err) {
			log(`could not hook ${name}: ${err}`)
		}
	}

	log('hooked socket event setters')
}

function unpatch() {
	if (patchedCtor && originalSend) {
		try {
			patchedCtor.prototype.send = originalSend
			log('unpatched WebSocket.prototype.send')
		} catch (err) {
			log(`unpatch failed: ${err}`)
		}
	}

	patchedCtor = null
	originalSend = null
}

function askForReload(reason: string) {
	if (askedReload) {
		log(`reload already asked once, not asking again (${reason})`)
		return false
	}
	if (!pluginApi || typeof pluginApi.requireReload !== 'function') {
		log(`no plugin handle to request a reload (${reason})`)
		return false
	}

	try {
		pluginApi.requireReload()
		askedReload = true
		if (storageRef && typeof storageRef.set === 'function') {
			try {
				storageRef.set({ askedReload: true })
			} catch {}
		}
		log(`asked for a reload (${reason})`)
		return true
	} catch (err) {
		log(`reload request failed: ${err}`)
		return false
	}
}

function reloadDiscord() {
	try {
		log('reloading Discord')
		reloadApp()
	} catch (err) {
		log(`reload failed: ${err}`)
	}
}

function boot(stage: string, ctx: any) {
	if (ctx?.plugin) pluginApi = ctx.plugin

	const storage = ctx?.jsonStorage
	if (storage) {
		storageRef = storage
		const cache = storage.cache ?? {}
		if ('enabled' in cache) enabled = !!cache.enabled
		if ('askedReload' in cache) askedReload = !!cache.askedReload
	}

	log(`${stage} stage, enabled=${enabled}, askedReload=${askedReload}`)
	if (typeof ctx?.cleanup === 'function') ctx.cleanup(unpatch)
	if (!enabled) return

	patchSend()
	patchSocketEvents()

	if (stage === 'start' && !booted) {
		booted = true
		setTimeout(() => {
			if (hasSpoofed) return
			const Ctor: any = (globalThis as any).WebSocket
			log(
				`no IDENTIFY yet; frames: ${frameCount}; sockets captured: ${capturedSockets.length}; class: ${Ctor ? Ctor.name || 'anonymous' : 'missing'}; still patched: ${!!(Ctor && patchedCtor && Ctor.prototype === patchedCtor.prototype)}`,
			)
			askForReload('start')
		}, 2500)
	}
}

const SettingsComponent: PluginSettingsComponent<{ jsonStorage: Settings }> = ({
	api: { jsonStorage },
}) => {
	const values = { ...Defaults, ...jsonStorage.use() }

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="EyeIcon" />}
						label="VR headset indicator"
						subLabel="Show the VR headset on your presence instead of the phone."
						value={values.enabled}
						onValueChange={next => {
							jsonStorage.set({ enabled: next })
							enabled = next
							log(`switch turned ${next ? 'on' : 'off'}`)
							patchSend()
							askedReload = false
							askForReload(next ? 'switch on' : 'switch off')
						}}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="ClockWarningIcon" />}
						label="Reload Discord"
						subLabel="Needed once after installing or changing the switch."
						onPress={reloadDiscord}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						subLabel="Copy what the plugin did, to send to Z3EM_EGY."
						onPress={() => {
							try {
								Clipboard.setString(buildLog())
								log('log copied')
							} catch (err) {
								log(`copy failed: ${err}`)
							}
						}}
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}

try {
	patchSend()
	log(`bundle evaluated, websocket patched: ${!!patchedCtor}`)
} catch {}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: Defaults,
	},
	init(ctx) {
		boot('init', ctx)
	},
	start(ctx) {
		boot('start', ctx)
	},
	SettingsComponent,
})
