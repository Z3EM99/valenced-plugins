import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import type { PluginSettingsComponent } from '@valenced/plugins/types'

const Spoof = 'Discord VR'
const Defaults = { enabled: true }
const MaxLogLines = 200

interface Settings {
	enabled: boolean
}

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

let patchedCtor: any = null
let originalSend: any = null
let lastSocket: any = null
let enabled = Defaults.enabled
const lines: string[] = []

function log(message: string) {
	lines.push(`${new Date().toISOString().slice(11, 23)}  ${message}`)
	if (lines.length > MaxLogLines) lines.splice(0, lines.length - MaxLogLines)
}

function buildLog() {
	return [
		'VR Status 1.0.0',
		`enabled: ${enabled}`,
		`websocket patched: ${!!patchedCtor}`,
		`socket send patched: ${!!(lastSocket && lastSocket.__vrStatusSocketPatched)}`,
		`socket handle: ${lastSocket ? 'yes' : 'no'}`,
		`spoof: browser and device set to ${Spoof}, os left untouched`,
		'---',
		...lines,
	].join('\n')
}

function spoofPayload(data: any) {
	const props = data.properties
	log(`IDENTIFY properties before: ${JSON.stringify(props)}`)
	props.browser = Spoof
	props.device = Spoof
	log(`IDENTIFY properties after: ${JSON.stringify(props)}`)
}

function rewriteString(data: any) {
	if (typeof data !== 'string') return data
	if (!data.includes('"properties"')) return data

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

function patchWebSocket() {
	if (patchedCtor) return true

	const Ctor: any = (globalThis as any).WebSocket
	if (!Ctor?.prototype || typeof Ctor.prototype.send !== 'function') {
		log('no global WebSocket found to patch')
		return false
	}

	originalSend = Ctor.prototype.send
	Ctor.prototype.send = function (this: any, data: any) {
		if (!enabled) return originalSend.call(this, data)

		const rewritten = rewriteString(data)
		if (rewritten !== data) lastSocket = this
		return originalSend.call(this, rewritten)
	}

	patchedCtor = Ctor
	log('patched WebSocket.prototype.send')
	return true
}

function unpatchWebSocket() {
	if (!patchedCtor || !originalSend) return

	try {
		patchedCtor.prototype.send = originalSend
		log('unpatched WebSocket.prototype.send')
	} catch (err) {
		log(`unpatch failed: ${err}`)
	}

	patchedCtor = null
	originalSend = null
}

function patchSocketSend(socket: any) {
	if (!socket || socket.__vrStatusSocketPatched) return false
	if (typeof socket.send !== 'function') return false

	const original = socket.send
	socket.send = function (this: any, op: number, data: any) {
		if (enabled && op === 2 && data?.properties) spoofPayload(data)
		return original.call(this, op, data)
	}

	socket.__vrStatusSocketPatched = true
	lastSocket = socket
	log('patched gateway socket.send')
	return true
}

function findGatewaySocket() {
	try {
		const [mod] = lookupModule(withProps('getSocket', 'isConnected') as any)
		if (mod && typeof (mod as any).getSocket === 'function') {
			const socket = (mod as any).getSocket()
			if (socket) {
				log('found the gateway socket through its module')
				return socket
			}
		}
		log('gateway socket module did not answer')
	} catch (err) {
		log(`gateway socket lookup failed: ${err}`)
	}

	return null
}

function apply() {
	if (!enabled) return

	patchWebSocket()

	const socket = lastSocket ?? findGatewaySocket()
	if (socket) patchSocketSend(socket)
}

function reconnect(reason: string) {
	const socket = lastSocket ?? findGatewaySocket()
	if (!socket) {
		log(`no socket to reconnect for (${reason})`)
		return false
	}

	patchSocketSend(socket)

	for (const target of [
		socket.ws,
		socket.webSocket,
		socket.socket,
		socket.connection,
	]) {
		if (target && typeof target.close === 'function') {
			try {
				log(`reconnecting to apply (${reason})`)
				target.close()
				return true
			} catch (err) {
				log(`close failed: ${err}`)
			}
		}
	}

	log(`no websocket handle to close (${reason}); restart Discord to apply`)
	return false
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
								apply()
								reconnect('switch on')
							} else {
								reconnect('switch off')
							}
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

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: Defaults,
	},
	start({ cleanup, jsonStorage }) {
		enabled = jsonStorage.cache?.enabled ?? Defaults.enabled
		log(`started, enabled=${enabled}`)

		cleanup(() => {
			log('stopped')
			unpatchWebSocket()
		})

		if (enabled) {
			apply()
			setTimeout(apply, 1500)
		}
	},
	SettingsComponent,
})
