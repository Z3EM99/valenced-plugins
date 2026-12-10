import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import {
	MicSession,
	MonitorSession,
	NO_LOOPBACK,
	KNOWN_SOUND,
	findEngine,
	findNativeEngine,
	loopbackPath,
	findSoundPlayer,
	hasMicPermission,
	playFile,
	readVolumes,
} from './audio'
import type { Playback } from './audio'
import type { ReactElement, ReactNode } from 'react'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet and reading them throws. Every design
 * component is therefore resolved when the screen draws, not at module scope.
 */
const design = () => (valenced as any).discord.design.Design

const Page = ((props: { children?: ReactNode }) => {
	const RealPage = (valenced as any).components.Page
	return <RealPage {...props} />
}) as unknown as (props: { children?: ReactNode }) => ReactElement

const Text = (props: any) => {
	const Real = design().Text
	return <Real {...props} />
}

/** How long the record-and-listen test records for. */
const MAX_SECONDS = 10
/** The longest a playback is allowed to hold the screen, whatever Discord reports. */
const MAX_WAIT_MS = 15000

type Status = 'idle' | 'monitoring' | 'recording' | 'playing'

export default function SettingsComponent(_props: { api?: any }) {
	// A settings screen that throws takes the whole plugin row down with it, so
	// the screen draws a plain message instead of letting the error escape.
	try {
		return (
			<Page>
				<ScrollView>
					<MicTestContent />
				</ScrollView>
			</Page>
		)
	} catch (error) {
		return <Broken error={error} />
	}
}

/**
 * The same test, opened from the Mic Test row inside Discord's Voice settings.
 * That screen draws its own header and background, so this one is just the
 * content on a scroll view.
 */
export function MicTestRouteScreen() {
	try {
		return (
			<ScrollView style={styles.route}>
				<MicTestContent />
			</ScrollView>
		)
	} catch (error) {
		return <Broken error={error} />
	}
}

function Broken({ error }: { error: unknown }) {
	return (
		<View style={styles.page}>
			<Text variant="text-md/semibold" color="text-default">
				Mic Test
			</Text>
			<Text variant="text-sm/medium" color="text-muted">
				The screen could not be drawn: {String(error)}
			</Text>
		</View>
	)
}

function MicTestContent() {
	const [status, setStatus] = useState<Status>('idle')
	const [level, setLevel] = useState(0)
	const [peak, setPeak] = useState(0)
	const [seconds, setSeconds] = useState(0)
	const [lastLength, setLastLength] = useState<number | null>(null)
	const [message, setMessage] = useState<string | null>(null)
	const [copied, setCopied] = useState(false)

	const monitor = useRef<MonitorSession | null>(null)
	const recorder = useRef<MicSession | null>(null)
	const playback = useRef<Playback | null>(null)
	const lastUri = useRef<string | null>(null)
	const autoStop = useRef<any>(null)
	const ticker = useRef<any>(null)

	useEffect(() => {
		return () => {
			stopTimers()
			playback.current?.stop()
			playback.current = null
			monitor.current?.stop()
			monitor.current = null
			const running = recorder.current
			recorder.current = null
			if (running != null) running.stop().catch(() => {})
		}
	}, [])

	function stopTimers() {
		if (autoStop.current != null) {
			clearTimeout(autoStop.current)
			autoStop.current = null
		}
		if (ticker.current != null) {
			clearInterval(ticker.current)
			ticker.current = null
		}
	}

	function onLevel(heard: number) {
		setLevel(heard)
		setPeak((was) => (heard > was ? heard : was))
	}

	async function startMonitor() {
		setMessage(null)
		setLevel(0)
		setPeak(0)
		try {
			if (!(await hasMicPermission())) {
				setMessage(
					'Discord does not have the microphone permission. Allow the microphone for Discord in Android settings, then try again.',
				)
				return
			}
			const session = new MonitorSession(findEngine())
			if (!session.supported) {
				setMessage(NO_LOOPBACK)
				return
			}
			session.start(onLevel)
			monitor.current = session
			setStatus('monitoring')
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	function stopMonitor() {
		monitor.current?.stop()
		monitor.current = null
		setLevel(0)
		setStatus('idle')
	}

	async function startRecording() {
		setMessage(null)
		setLevel(0)
		setPeak(0)
		setSeconds(0)
		try {
			if (!(await hasMicPermission())) {
				setMessage(
					'Discord does not have the microphone permission. Allow the microphone for Discord in Android settings, then try again.',
				)
				return
			}
			const session = new MicSession(findEngine())
			findSoundPlayer()
			await session.start(onLevel)
			recorder.current = session
			setStatus('recording')
			autoStop.current = setTimeout(() => {
				void finishRecording()
			}, MAX_SECONDS * 1000)
			ticker.current = setInterval(() => setSeconds((was) => was + 1), 1000)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	async function finishRecording() {
		stopTimers()
		const running = recorder.current
		if (running == null) return
		recorder.current = null
		setLevel(0)
		try {
			const recording = await running.stop()
			lastUri.current = recording.uri
			setLastLength(recording.durationMs)
			await play(recording.uri, recording.durationMs)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	async function play(uri: string, durationMs: number) {
		stopPlayback()
		const started = await playFile(findSoundPlayer(), uri)
		playback.current = started
		setStatus('playing')
		// Discord reports the recording's length, and a build that reports it in
		// something other than milliseconds would otherwise leave the screen
		// sitting in "Playing it back" with every button greyed out.
		const wait = Math.min(MAX_WAIT_MS, Math.max(600, durationMs + 300))
		await new Promise((resolve) => setTimeout(resolve, wait))
		if (playback.current === started) {
			playback.current = null
			setStatus('idle')
		}
	}

	/** Playback is stopped on demand as well as on its own timer. */
	function stopPlayback() {
		playback.current?.stop()
		playback.current = null
	}

	/** The same player, a sound Discord itself serves, no microphone involved. */
	async function copyReport() {
		const text = `Mic Test build check: ${buildReport()}`
		try {
			const Clipboard = (valenced as any).externals?.ReactNativeClipboard?.Clipboard
			await Clipboard?.setString?.(text)
			setCopied(true)
			setTimeout(() => setCopied(false), 2500)
		} catch (error) {
			setMessage(`Could not copy: ${explain(error)}`)
		}
	}

	async function playKnown() {
		setMessage(null)
		try {
			stopPlayback()
			const started = await playFile(findSoundPlayer(), KNOWN_SOUND)
			playback.current = started
			setStatus('playing')
			setTimeout(() => {
				if (playback.current === started) {
					playback.current = null
					setStatus('idle')
				}
			}, 6000)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	async function playAgain() {
		if (lastUri.current == null) return
		setMessage(null)
		try {
			await play(lastUri.current, lastLength ?? 1000)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	const monitoring = status === 'monitoring'
	const recording = status === 'recording'
	const playing = status === 'playing'
	const busy = recording || playing
	const left = MAX_SECONDS - seconds

	return (
		<View style={styles.page}>
					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							Live monitoring is not available on this build
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Discord's voice engine on this phone has no loopback, so the
							microphone cannot be played straight back as you speak. Record and
							hear it below does the same job a few seconds later.
						</Text>
					</View>

					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							{recording
								? `Recording, ${left} seconds left`
								: playing
									? 'Playing it back'
									: 'Record and hear it'}
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Record up to {MAX_SECONDS} seconds and hear the file back.
						</Text>

						<View style={styles.meterTrack}>
							<View
								style={[styles.meterFill, { width: `${Math.round(level * 100)}%` }]}
							/>
						</View>
						<View style={styles.meterLegend}>
							<Text variant="text-xs/medium" color="text-muted">
								level
							</Text>
							<Text variant="text-xs/medium" color="text-muted">
								{recording ? `${Math.round(peak * 100)}% peak` : ''}
							</Text>
						</View>
						<Pressable
							style={[styles.button, busy || monitoring ? styles.buttonOff : null]}
							disabled={busy || monitoring}
							onPress={() => {
								if (recording) void finishRecording()
								else void startRecording()
							}}
						>
							<Text variant="text-sm/medium" color="text-default">
								{recording ? 'Stop and hear it' : 'Record and hear it'}
							</Text>
						</Pressable>
						{lastUri.current != null && !busy && !monitoring ? (
							<Pressable
								style={styles.buttonQuiet}
								onPress={() => {
									void playAgain()
								}}
							>
								<Text variant="text-sm/medium" color="text-default">
									{lastLength != null
										? `Play it again (${(lastLength / 1000).toFixed(1)}s)`
										: 'Play it again'}
								</Text>
							</Pressable>
						) : null}
						<Pressable
							style={styles.buttonQuiet}
							disabled={recording || monitoring}
							onPress={() => {
								void playKnown()
							}}
						>
							<Text variant="text-sm/medium" color="text-default">
								Play a sound Discord serves
							</Text>
						</Pressable>
						{message != null ? (
							<Text variant="text-sm/medium" color="text-danger">
								{message}
							</Text>
						) : null}
					</View>

					<View style={styles.note}>
						<Text variant="text-md/semibold" color="text-default">
							What you are hearing
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Both tests use Discord's own voice engine, so what you hear is the audio
							Discord itself would send. Speak normally and watch the bar: if it barely
							moves, the microphone is quiet or far away; if it sits at the top the
							whole time, you are too loud or too close.
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Nothing here is sent anywhere or saved to a message. A recording stays on
							this phone.
						</Text>
						<View style={styles.checkRow}>
							<Text variant="text-xs/medium" color="text-muted" style={styles.checkText}>
								Build check: {buildReport()}
							</Text>
							<Pressable
								style={styles.copyButton}
								onPress={() => {
									void copyReport()
								}}
							>
								<Text variant="text-xs/medium" color="text-default">
									{copied ? 'Copied' : 'Copy'}
								</Text>
							</Pressable>
						</View>
					</View>
		</View>
	)
}

/**
 * What this Discord build actually offers, read when the screen draws. It is
 * the first thing to read when a test stays silent: no engine means nothing on
 * the screen can work, and an engine without loopback means only recording can.
 */
function buildReport(): string {
	const parts: string[] = []
	try {
		const engine = findEngine() as any
		parts.push('voice engine found')
		parts.push(
			typeof engine.setLoopback === 'function'
				? 'live monitoring available'
				: 'live monitoring missing',
		)
	} catch (error) {
		parts.push(`voice engine missing (${explain(error)})`)
	}
	try {
		findSoundPlayer()
		parts.push('sound player found')
	} catch (error) {
		parts.push(`sound player missing (${explain(error)})`)
	}
	try {
		const native = findNativeEngine()
		parts.push(
			native == null
				? 'native voice engine missing'
				: typeof native.setLoopback === 'function'
					? 'native loopback found'
					: 'native loopback missing',
		)
	} catch (error) {
		parts.push(`native voice engine missing (${explain(error)})`)
	}
	try {
		const volumes = readVolumes()
		// Discord keeps these in hundredths of a percent, so 10000 is 100%.
		const percent = (value: number | null) => {
			if (value == null || Number.isNaN(value)) return '?'
			const shown = value / 100
			return `${shown >= 100 ? Math.round(shown) : shown.toFixed(0)}%`
		}
		parts.push(`volume in ${percent(volumes.input)} out ${percent(volumes.output)}`)
	} catch {}
	parts.push(`loopback ${loopbackPath()}`)
	return parts.join(' · ')
}

function explain(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error)
	return text.length > 0 ? text : 'The test could not run.'
}

const styles: Record<string, any> = {
	page: { padding: 16, gap: 12 },
	route: { flex: 1 },
	card: { gap: 10 },
	note: { gap: 6, paddingTop: 4 },
	meterTrack: {
		height: 10,
		borderRadius: 5,
		overflow: 'hidden',
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	meterFill: { height: 10, borderRadius: 5, backgroundColor: '#3ca607' },
	meterLegend: { flexDirection: 'row', justifyContent: 'space-between' },
	button: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	buttonOff: { opacity: 0.5 },
	checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
	checkText: { flex: 1 },
	copyButton: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 8,
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	buttonQuiet: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 10,
	},
}
