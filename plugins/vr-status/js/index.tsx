import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import type { PluginSettingsComponent } from '@valenced/plugins/types'

const Defaults = { enabled: false }
const MaxLogLines = 300

interface Settings {
	enabled: boolean
}

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const lines: string[] = []

let enabled = Defaults.enabled
let hasSpoofed = false
let patchedSend: any = null
let originalSend: any = null
let gateway: any = null
let gatewayPatched = false
let storageRef: any = null

function log(message: string) {
	lines.push(`${new Date().toISOString().slice(11, 23)}  ${message}`)
	if (lines.length > MaxLogLines) lines.splice(0, lines.length - MaxLogLines)
}

function buildLog() {
	return [
		'VR Status 1.0.5',
		`enabled: ${enabled}`,
		`spoofed an IDENTIFY: ${hasSpoofed}`,
		`gateway object: ${gateway ? 'found' : 'not found'}`,
		`gateway patched: ${gatewayPatched}`,
		`websocket send patched: ${!!patchedSend}`,
		'spoof: os Android, browser Discord VR, device Meta Quest 3',
		'---',
		...lines,
	].join('\n')
}

function spoofProps(props: any) {
	if (!props) return
	log(`IDENTIFY before: ${JSON.stringify(props)}`)
	props.os = 'Android'
	props.browser = 'Discord VR'
	props.device = 'Meta Quest 3'
	log(`IDENTIFY after: ${JSON.stringify(props)}`)
	hasSpoofed = true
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
	log('patched WebSocket.prototype.send')
	return true
}

function findGateway() {
	const attempts = [['getSocket'], ['getSocket', 'isConnected']]

	for (const props of attempts) {
		try {
			const finders = (globalThis as any).valenced.modules.finders
			const filters = finders.filters
			const found = finders.lookupModule(filters.withProps(...props))
			const mod = found?.[0]

			if (mod && typeof mod.getSocket === 'function') {
				const socket = mod.getSocket()
				if (socket) {
					log(`gateway object found with withProps(${props.join(', ')})`)
					return socket
				}
				log(`getSocket returned nothing (${props.join(', ')})`)
			} else {
				log(`no module for withProps(${props.join(', ')})`)
			}
		} catch (err) {
			log(`finder failed (${props.join(', ')}): ${err}`)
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
			log('patched the gateway send(op, data)')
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
			log('patched _doIdentify')
		}
	} catch (err) {
		log(`could not patch _doIdentify: ${err}`)
	}

	gatewayPatched = true
	return true
}

function reconnect() {
	const socket = gateway ?? findGateway()
	if (!socket) {
		log('no gateway object to reconnect')
		return false
	}

	try {
		if (typeof socket.close === 'function') {
			log('closing the gateway connection once')
			socket.close()
			return true
		}
		if (socket.ws && typeof socket.ws.close === 'function') {
			log('closing the gateway websocket once')
			socket.ws.close()
			return true
		}
	} catch (err) {
		log(`close failed: ${err}`)
	}

	log('nothing to close')
	return false
}

function applyWithConfirm(reason: string) {
	const Alert: any = (globalThis as any).valenced?.react?.ReactNative?.Alert
	if (!Alert || typeof Alert.alert !== 'function') {
		log(`no Alert available, not reconnecting (${reason})`)
		return
	}

	patchWebSocketSend()
	patchGateway(gateway ?? findGateway())

	Alert.alert(
		'Apply VR status',
		'Discord will sign you out to apply this. You can log back in normally right after.\n\nCancel turns the plugin off and changes nothing.',
		[
			{
				text: 'Cancel',
				style: 'cancel',
				onPress() {
					log('cancelled, turning the plugin off')
					enabled = false
					hasSpoofed = false
					try {
						storageRef?.set({ enabled: false })
					} catch {}
				},
			},
			{
				text: 'Continue',
				style: 'destructive',
				onPress() {
					log(`confirmed, applying (${reason})`)
					enabled = true
					try {
						storageRef?.set({ enabled: true })
					} catch {}
					patchWebSocketSend()
					patchGateway(gateway ?? findGateway())
					reconnect()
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
	}

	log(`${stage} stage, enabled=${enabled}`)
	if (!enabled) return

	patchWebSocketSend()
	patchGateway(findGateway())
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
						subLabel="Shows the Meta Quest headset instead of the phone. Discord signs you out once to apply it."
						value={values.enabled}
						onValueChange={next => {
							if (!next) {
								enabled = false
								jsonStorage.set({ enabled: false })
								log('switch off')
								return
							}
							applyWithConfirm('switch on')
						}}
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
	patchWebSocketSend()
	log('bundle evaluated')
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
