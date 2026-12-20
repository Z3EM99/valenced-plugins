import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { reloadApp } from '@valenced/modules/native/app'
import type { PluginSettingsComponent } from '@valenced/plugins/types'

const Spoof = 'Discord VR'
const Defaults = { enabled: true }
const MaxLogLines = 300

interface Settings {
	enabled: boolean
}

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const lines: string[] = []
const opCounts: Record<string, number> = {}
const wsInstances: { socket: any; url: string }[] = []

let enabled = Defaults.enabled
let hasSpoofed = false
let frameCount = 0
let patchedCtor: any = null
let originalSend: any = null
let lastSocket: any = null
let booted = false
let pluginApi: any = null

function log(message: string) {
	lines.push(`${new Date().toISOString().slice(11, 23)}  ${message}`)
	if (lines.length > MaxLogLines) lines.splice(0, lines.length - MaxLogLines)
}

function opSummary() {
	const parts = Object.keys(opCounts).map(key => `${key} x${opCounts[key]}`)
	return parts.length ? parts.join(', ') : 'none'
}

function buildLog() {
	return [
		'VR Status 1.0.2',
		`enabled: ${enabled}`,
		`spoofed an IDENTIFY: ${hasSpoofed}`,
		`websocket patched: ${!!patchedCtor}`,
		`outbound frames seen: ${frameCount} (${opSummary()})`,
		`sockets opened: ${wsInstances.length}`,
		`gateway socket handle: ${lastSocket ? 'yes' : 'no'}`,
		`spoof: browser and device set to ${Spoof}, os left untouched`,
		'---',
		...lines,
	].join('\n')
}

function spoofPayload(data: any) {
	const props = data.properties
	log(`IDENTIFY before: ${JSON.stringify(props)}`)
	props.browser = Spoof
	props.device = Spoof
	log(`IDENTIFY after: ${JSON.stringify(props)}`)
	hasSpoofed = true
}

function rewriteString(data: string) {
	let payload: any
	try {
		payload = JSON.parse(data)
	} catch {
		return data
	}

	if (!payload || payload.op !== 2 || !payload.d || !payload.d.properties)
		return data

	spoofPayload(payload.d)
	return JSON.stringify(payload)
}

function peekOp(data: string) {
	const match = /"op"\s*:\s*(\d+)/.exec(data)
	return match ? match[1] : null
}

function noteFrame(label: string) {
	frameCount++
	opCounts[label] = (opCounts[label] ?? 0) + 1
	if (frameCount <= 6) log(`outbound frame ${frameCount}: ${label}`)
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
		try {
			if (typeof data === 'string') {
				if (data.includes('"properties"')) {
					const rewritten = rewriteString(data)
					if (rewritten !== data) {
						lastSocket = this
						return originalSend.call(this, rewritten)
					}
				}

				const op = peekOp(data)
				if (op !== null) {
					noteFrame(`op${op}`)
					if (op === '1') lastSocket = this
				}
			} else {
				noteFrame(typeof data)
			}
		} catch (err) {
			log(`send hook error: ${err}`)
		}

		return originalSend.call(this, data)
	}

	patchedCtor = Ctor
	log('patched WebSocket.prototype.send')
	return true
}

function patchCtor() {
	const Ctor: any = (globalThis as any).WebSocket
	if (!Ctor || Ctor.__vrStatusTracked) return

	const Wrapped = function (this: any, url: any, protocols?: any) {
		const socket = new Ctor(url, protocols)
		try {
			const text = String(url)
			wsInstances.push({ socket, url: text })
			if (/gateway/i.test(text)) {
				lastSocket = socket
				log(`gateway socket opened: ${text.split('?')[0]}`)
			}
		} catch (err) {
			log(`socket tracking error: ${err}`)
		}
		return socket
	} as any

	Wrapped.prototype = Ctor.prototype
	Wrapped.__vrStatusTracked = true

	try {
		;(globalThis as any).WebSocket = Wrapped
		log('wrapped the WebSocket constructor')
	} catch (err) {
		log(`could not wrap the WebSocket constructor: ${err}`)
	}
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

function findGatewaySocket() {
	const namespaces: [string, any][] = []

	try {
		namespaces.push(['modules.finders', (globalThis as any).valenced.modules.finders])
	} catch {}
	try {
		namespaces.push([
			'discord.finders',
			(globalThis as any).valenced.discord.utils.modules.finders,
		])
	} catch {}

	for (const [name, api] of namespaces) {
		if (!api) {
			log(`${name}: missing`)
			continue
		}
		if (typeof api.lookupModule !== 'function') {
			log(`${name}: no lookupModule`)
			continue
		}

		let withProps: any = null
		try {
			withProps = (globalThis as any).valenced.modules.finders.filters.withProps
		} catch {}
		if (typeof withProps !== 'function') {
			log(`${name}: no withProps`)
			continue
		}

		try {
			const [mod] = api.lookupModule(withProps('getSocket', 'isConnected'))
			if (mod && typeof mod.getSocket === 'function') {
				const socket = mod.getSocket()
				if (socket) {
					log(`${name}: gateway socket found`)
					return socket
				}
			}
			log(`${name}: module did not answer`)
		} catch (err) {
			log(`${name}: lookup failed - ${err}`)
		}
	}

	return null
}

function patchIdentify(socket: any) {
	if (!socket || socket.__vrStatusIdentifyPatched) return false
	if (typeof socket._doIdentify !== 'function') return false

	const original = socket._doIdentify
	socket._doIdentify = function (this: any) {
		try {
			log('identify method called, spoofing its properties')
			if (this?.identifyProperties)
				spoofPayload({ properties: this.identifyProperties })
		} catch (err) {
			log(`identify patch error: ${err}`)
		}
		return original.apply(this, arguments as any)
	}

	socket.__vrStatusIdentifyPatched = true
	log('patched the gateway identify method')
	return true
}

function reconnect(reason: string) {
	if (hasSpoofed) {
		log(`already spoofed this session (${reason}), no reconnect needed`)
		return true
	}

	const socket = lastSocket ?? findGatewaySocket()
	if (!socket) {
		log(`no socket handle to reconnect (${reason})`)
		return false
	}

	patchIdentify(socket)

	if ('sessionId' in socket) {
		try {
			socket.sessionId = null
			socket.seq = 0
			log('cleared the session id so the next connect identifies fresh')
		} catch (err) {
			log(`could not clear the session id: ${err}`)
		}
	}

	const handles = [
		socket.ws,
		socket.webSocket,
		socket.socket,
		socket.connection,
	]

	if (!handles.some(Boolean) && typeof socket.close === 'function')
		handles.push(socket)

	for (const handle of handles) {
		if (handle && typeof handle.close === 'function') {
			try {
				log(`reconnecting to apply (${reason})`)
				handle.close()
				return true
			} catch (err) {
				log(`close failed: ${err}`)
			}
		}
	}

	log(`nothing to close (${reason})`)
	return false
}

function askForReload(reason: string) {
	if (!pluginApi || typeof pluginApi.requireReload !== 'function') {
		log(`no plugin handle to request a reload (${reason})`)
		return false
	}

	try {
		pluginApi.requireReload()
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
	const storage = ctx?.jsonStorage
	if (ctx?.plugin) pluginApi = ctx.plugin
	if (storage?.cache && 'enabled' in storage.cache) enabled = !!storage.cache.enabled
	log(`${stage} stage, enabled=${enabled}`)

	if (typeof ctx?.cleanup === 'function') ctx.cleanup(unpatch)
	if (!enabled) return

	patchSend()
	patchCtor()

	if (stage === 'start' && !booted) {
		booted = true
		setTimeout(() => {
			if (hasSpoofed) return
			reconnect('start')
			setTimeout(() => {
				if (hasSpoofed) return
				log(
					`still not spoofed; frames seen: ${frameCount}, socket: ${lastSocket ? 'yes' : 'no'}`,
				)
				askForReload('start')
			}, 1500)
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

							if (next) {
								patchSend()
								reconnect('switch on')
							}
						}}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="ClockWarningIcon" />}
						label="Reload Discord"
						subLabel="Needed once after installing or turning the headset on."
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
