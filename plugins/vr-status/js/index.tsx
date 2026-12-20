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

let enabled = Defaults.enabled
let hasSpoofed = false
let frameCount = 0
let patchedCtor: any = null
let originalSend: any = null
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
		'VR Status 1.0.3',
		`enabled: ${enabled}`,
		`spoofed an IDENTIFY: ${hasSpoofed}`,
		`websocket patched: ${!!patchedCtor}`,
		`outbound frames seen: ${frameCount} (${opSummary()})`,
		`spoof: browser and device set to ${Spoof}, os left untouched`,
		'no forced reconnect: the spoof applies on the next gateway connect',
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
					if (rewritten !== data) return originalSend.call(this, rewritten)
				}

				const op = peekOp(data)
				if (op !== null) noteFrame(`op${op}`)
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

	if (stage === 'start' && !booted) {
		booted = true
		setTimeout(() => {
			if (hasSpoofed) return
			const W: any = (globalThis as any).WebSocket
			log(
				`no IDENTIFY seen yet; frames seen: ${frameCount}; websocket class: ${W ? W.name || 'anonymous' : 'missing'}; still patched: ${!!(W && patchedCtor && W.prototype === patchedCtor.prototype)}`,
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
