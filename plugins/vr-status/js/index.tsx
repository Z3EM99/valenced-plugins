import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import type { PluginSettingsComponent } from '@valenced/plugins/types'

const Defaults = { enabled: true, confirmed: false, closeAttempted: false, logTail: '' }
const MaxLogLines = 400

interface Settings {
	enabled: boolean
	confirmed: boolean
	closeAttempted: boolean
	logTail: string
}

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const lines: string[] = []

let enabled = Defaults.enabled
let confirmed = Defaults.confirmed
let closeAttempted = Defaults.closeAttempted
let hasSpoofed = false
let patchedSend: any = null
let originalSend: any = null
let gateway: any = null
let gatewayPatched = false
let storageRef: any = null
let closedThisRun = false

// Anything that looks like a token, a JWT or a long opaque id never reaches the log.
const SecretPatterns = [
	/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{15,}/g,
	/mfa\.[A-Za-z0-9_-]{10,}/g,
	/[A-Za-z0-9_-]{40,}/g,
]

function scrub(text: any) {
	let out = String(text)
	for (const pattern of SecretPatterns) out = out.replace(pattern, '<redacted>')
	return out
}

function stamp() {
	return new Date().toISOString().slice(11, 23)
}

function persist() {
	if (!storageRef || typeof storageRef.set !== 'function') return
	try {
		storageRef.set({
			enabled,
			confirmed,
			closeAttempted,
			logTail: lines.slice(-40).join('\n'),
		})
	} catch (err) {
		lines.push(`${stamp()}  persist failed: ${scrub(err)}`)
	}
}

function log(message: string, keep?: boolean) {
	lines.push(`${stamp()}  ${scrub(message)}`)
	if (lines.length > MaxLogLines) lines.splice(0, lines.length - MaxLogLines)
	if (keep) persist()
}

function buildLog() {
	return [
		'VR Status 1.0.8',
		`enabled: ${enabled}`,
		`confirmed: ${confirmed}`,
		`close already attempted: ${closeAttempted}`,
		`spoofed an IDENTIFY: ${hasSpoofed}`,
		`gateway object: ${gateway ? 'found' : 'not found'}`,
		`gateway patched: ${gatewayPatched}`,
		`websocket send patched: ${!!patchedSend}`,
		'this build never reconnects on start; it closes the gateway at most once, ever, and only after you tap Continue',
		'the log holds step names, field names and the three values this plugin writes; never a token, a session id or a frame body',
		'---',
		...lines,
	].join('\n')
}

function describe(value: any) {
	try {
		if (!value) return String(value)
		if (typeof value === 'function') return 'function'
		if (typeof value === 'object') {
			const keys = Object.keys(value)
			return `{${keys.slice(0, 10).join(',')}${keys.length > 10 ? ',...' : ''}}`
		}
		return typeof value
	} catch {
		return 'unreadable'
	}
}

function spoofProps(props: any) {
	if (!props) return

	const others: string[] = []
	for (const key in props) {
		if (key !== 'os' && key !== 'browser' && key !== 'device') others.push(key)
	}

	log(
		`IDENTIFY field names: os, browser, device${others.length ? `, ${others.join(', ')}` : ''} (other values are never read into the log)`,
	)
	log(
		`IDENTIFY rewrite: os ${props.os} -> Android; browser ${props.browser} -> Discord VR; device ${props.device} -> Meta Quest 3`,
	)

	props.os = 'Android'
	props.browser = 'Discord VR'
	props.device = 'Meta Quest 3'

	log('IDENTIFY rewritten')
	hasSpoofed = true
	persist()
}

function patchWebSocketSend() {
	if (patchedSend) return true

	const Ctor: any = (globalThis as any).WebSocket
	if (!Ctor?.prototype || typeof Ctor.prototype.send !== 'function') {
		log('no global WebSocket to patch')
		return false
	}

	originalSend = Ctor.prototype.send
	Ctor.prototype.send = function (this: any, data: any) {
		try {
			if (enabled && typeof data === 'string' && data.includes('"properties"')) {
				const payload = JSON.parse(data)
				if (payload?.op === 2 && payload.d?.properties) {
					spoofProps(payload.d.properties)
					return originalSend.call(this, JSON.stringify(payload))
				}
			}
		} catch (err) {
			log(`send hook error: ${err}`)
		}

		return originalSend.call(this, data)
	}

	patchedSend = Ctor
	log('patched WebSocket.prototype.send', true)
	return true
}

function pick(mod: any) {
	if (!mod) return null

	let target: any = null
	if (typeof mod.getSocket === 'function') target = mod
	else if (mod.default && typeof mod.default.getSocket === 'function') target = mod.default

	if (!target) {
		log(`match has no getSocket: ${describe(mod)}`)
		return null
	}

	try {
		const socket = target.getSocket()
		if (socket) return socket
		log('getSocket returned nothing')
	} catch (err) {
		log(`getSocket threw: ${err}`)
	}

	return null
}

function findGateway() {
	const V: any = (globalThis as any).valenced
	let api: any = null
	try {
		api = V.modules.finders
	} catch (err) {
		log(`modules.finders missing: ${err}`)
		return null
	}

	let filters: any = null
	try {
		filters = V.modules.finders.filters
	} catch (err) {
		log(`filters missing: ${err}`)
		return null
	}

	const attempts: [string, () => any][] = [
		['withProps(getSocket)', () => filters.withProps('getSocket')],
		['withProps(getSocket,isConnected)', () => filters.withProps('getSocket', 'isConnected')],
		['withSingleProp(getSocket)', () => (filters.withSingleProp ? filters.withSingleProp('getSocket') : null)],
		['withSingleProp(sessionId)', () => (filters.withSingleProp ? filters.withSingleProp('sessionId') : null)],
	]

	for (const [label, build] of attempts) {
		let filter: any = null
		try {
			filter = build()
		} catch (err) {
			log(`${label}: filter failed - ${err}`)
			continue
		}
		if (!filter) {
			log(`${label}: filter not available`)
			continue
		}

		try {
			const found = api.lookupModule(filter)
			const mod = found?.[0]
			const id = found?.[1]
			if (!mod) {
				log(`${label}: no match`)
				continue
			}
			log(`${label}: match id ${id} ${describe(mod)}`)
			const picked = pick(mod)
			if (picked) {
				log(`${label}: gateway object found`, true)
				return picked
			}
		} catch (err) {
			log(`${label}: lookup failed - ${err}`)
		}
	}

	return null
}

function patchGateway(socket: any) {
	if (!socket) return false
	gateway = socket

	try {
		const proto = Object.getPrototypeOf(socket)
		if (proto && typeof proto.send === 'function' && !proto.__vrStatusSendPatched) {
			const original = proto.send
			proto.send = function (this: any, op: any, data: any) {
				try {
					if (enabled && op === 2 && data?.properties) spoofProps(data.properties)
				} catch (err) {
					log(`gateway send hook error: ${err}`)
				}
				return original.apply(this, arguments as any)
			}
			proto.__vrStatusSendPatched = true
			log('patched the gateway send(op, data)', true)
		}
	} catch (err) {
		log(`could not patch the gateway send: ${err}`)
	}

	try {
		if (typeof socket._doIdentify === 'function' && !socket.__vrStatusIdentifyPatched) {
			const originalIdentify = socket._doIdentify
			socket._doIdentify = function (this: any) {
				try {
					if (enabled && this?.identifyProperties)
						spoofProps(this.identifyProperties)
				} catch (err) {
					log(`identify hook error: ${err}`)
				}
				return originalIdentify.apply(this, arguments as any)
			}
			socket.__vrStatusIdentifyPatched = true
			log('patched _doIdentify', true)
		}
	} catch (err) {
		log(`could not patch _doIdentify: ${err}`)
	}

	gatewayPatched = true
	return true
}

function closeOnce() {
	if (closeAttempted || closedThisRun) {
		log('a close was already attempted once before; refusing to close again', true)
		return false
	}

	closeAttempted = true
	persist()
	log('recording the single close attempt before doing it', true)

	const socket = gateway ?? findGateway()
	if (!socket) {
		log('no gateway object to close; the single attempt is used up', true)
		return false
	}

	closedThisRun = true

	try {
		if (typeof socket.close === 'function') {
			log('closing the gateway connection, once', true)
			socket.close()
			return true
		}
		if (socket.ws && typeof socket.ws.close === 'function') {
			log('closing the gateway websocket, once', true)
			socket.ws.close()
			return true
		}
	} catch (err) {
		log(`close failed: ${err}`, true)
	}

	log('nothing to close; the single attempt is used up', true)
	return false
}

function showConfirm(reason: string) {
	const Alert: any = (globalThis as any).valenced?.react?.ReactNative?.Alert
	if (!Alert || typeof Alert.alert !== 'function') {
		log(`no Alert available (${reason})`, true)
		return
	}

	if (closeAttempted)
		log(`the single close was already used, so this will only patch future connects (${reason})`, true)

	log(`showing the warning (${reason})`, true)
	Alert.alert(
		'Apply VR status',
		'Discord will sign you out once to apply this. You can log back in normally right after.\n\nThis happens at most once. Cancel turns the plugin off and changes nothing.',
		[
			{
				text: 'Cancel',
				style: 'cancel',
				onPress() {
					log('warning cancelled, plugin off', true)
					enabled = false
					confirmed = true
					persist()
				},
			},
			{
				text: 'Continue',
				style: 'destructive',
				onPress() {
					log('warning accepted', true)
					enabled = true
					confirmed = true
					persist()
					patchWebSocketSend()
					patchGateway(gateway ?? findGateway())
					closeOnce()
				},
			},
		],
	)
}

function boot(stage: string, ctx: any) {
	const storage = ctx?.jsonStorage
	if (storage) {
		storageRef = storage
		const cache = storage.cache ?? {}
		if ('enabled' in cache) enabled = !!cache.enabled
		if ('confirmed' in cache) confirmed = !!cache.confirmed
		if ('closeAttempted' in cache) closeAttempted = !!cache.closeAttempted
		if (cache.logTail) {
			for (const line of String(cache.logTail).split('\n')) if (line) lines.push(line)
		}
	}

	log(
		`${stage} stage, enabled=${enabled}, confirmed=${confirmed}, closeAttempted=${closeAttempted}`,
		true,
	)

	if (!enabled) return

	patchWebSocketSend()
	patchGateway(findGateway())
	log(`${stage}: patched only, no reconnect on start`)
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
						subLabel="Shows the Meta Quest headset instead of the phone. Turning this on asks once before it signs you out."
						value={values.enabled}
						onValueChange={next => {
							log(`switch turned ${next ? 'on' : 'off'}`, true)
							if (!next) {
								enabled = false
								jsonStorage.set({ enabled: false })
								return
							}
							showConfirm('switch on')
						}}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						subLabel="Copy the plugin's steps. No tokens, session ids or message bodies are in it."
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
	patchWebSocketSend()
	log('bundle evaluated', true)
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
