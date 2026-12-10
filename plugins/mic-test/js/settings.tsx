import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import {
	MicSession,
	findEngine,
	findSoundPlayer,
	hasMicPermission,
	playFile,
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

/** How long one test records for before it stops itself. */
const MAX_SECONDS = 15

type Status = 'idle' | 'recording' | 'playing'

export default function SettingsComponent(_props: { api?: any }) {
	// A settings screen that throws takes the whole plugin row down with it, so
	// the screen draws a plain message instead of letting the error escape.
	try {
		return <MicTestScreen />
	} catch (error) {
		return (
			<Page>
				<View style={styles.page}>
					<Text variant="text-md/semibold" color="text-default">
						Mic Test
					</Text>
					<Text variant="text-sm/medium" color="text-muted">
						The settings screen could not be drawn: {String(error)}
					</Text>
				</View>
			</Page>
		)
	}
}

function MicTestScreen() {
	const [status, setStatus] = useState<Status>('idle')
	const [level, setLevel] = useState(0)
	const [peak, setPeak] = useState(0)
	const [seconds, setSeconds] = useState(0)
	const [lastLength, setLastLength] = useState<number | null>(null)
	const [message, setMessage] = useState<string | null>(null)

	const session = useRef<MicSession | null>(null)
	const playback = useRef<Playback | null>(null)
	const lastUri = useRef<string | null>(null)
	const autoStop = useRef<any>(null)
	const ticker = useRef<any>(null)

	useEffect(() => {
		return () => {
			stopTimers()
			playback.current?.stop()
			playback.current = null
			const running = session.current
			session.current = null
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

	async function startTest() {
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
			const running = new MicSession(findEngine())
			// Fail before recording if the player is missing, not after.
			findSoundPlayer()
			await running.start((heard) => {
				setLevel(heard)
				setPeak((was) => (heard > was ? heard : was))
			})
			session.current = running
			setStatus('recording')
			autoStop.current = setTimeout(() => {
				void finishTest()
			}, MAX_SECONDS * 1000)
			ticker.current = setInterval(() => {
				setSeconds((was) => was + 1)
			}, 1000)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	async function finishTest() {
		stopTimers()
		const running = session.current
		if (running == null) return
		session.current = null
		setLevel(0)
		setStatus('playing')
		try {
			const recording = await running.stop()
			lastUri.current = recording.uri
			setLastLength(recording.durationMs)
			await play(recording.uri)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	async function play(uri: string) {
		playback.current?.stop()
		const started = playFile(findSoundPlayer(), uri)
		playback.current = started
		setStatus('playing')
		await started.done
		if (playback.current === started) {
			playback.current = null
			setStatus('idle')
		}
	}

	async function playAgain() {
		if (lastUri.current == null) return
		setMessage(null)
		try {
			await play(lastUri.current)
		} catch (error) {
			setStatus('idle')
			setMessage(explain(error))
		}
	}

	const recording = status === 'recording'
	const busy = status === 'playing'
	const left = MAX_SECONDS - seconds

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							{recording
								? `Recording, ${left} seconds left`
								: busy
									? 'Playing it back'
									: 'Mic test'}
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							{recording
								? 'Speak the way you would in a call.'
								: busy
									? 'Listen on the phone, or on the headphones you use for calls.'
									: `Record up to ${MAX_SECONDS} seconds of your microphone and hear it back.`}
						</Text>

						<View style={styles.meterTrack}>
							<View
								style={[
									styles.meterFill,
									{ width: `${Math.round(level * 100)}%` },
								]}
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
							style={[styles.button, busy ? styles.buttonOff : null]}
							disabled={busy}
							onPress={() => {
								if (recording) void finishTest()
								else if (!busy) void startTest()
							}}
						>
							<Text variant="text-md/semibold" color="text-default">
								{recording ? 'Stop and hear it' : 'Start test'}
							</Text>
						</Pressable>

						{lastUri.current != null && !recording && !busy ? (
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
							This records through Discord's own voice engine, so what you hear back
							is the audio Discord itself would send. Speak normally and watch the
							bar: if it barely moves, the microphone is quiet or far away; if it sits
							at the top the whole time, you are too loud or too close.
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							The test stops itself after {MAX_SECONDS} seconds. The recording stays
							on this phone and is never sent anywhere.
						</Text>
					</View>
				</View>
			</ScrollView>
		</Page>
	)
}

function explain(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error)
	return text.length > 0 ? text : 'The test could not run.'
}

const styles: Record<string, any> = {
	page: { padding: 16, gap: 12 },
	card: { gap: 10 },
	note: { gap: 6, paddingTop: 4 },
	meterTrack: {
		height: 10,
		borderRadius: 5,
		overflow: 'hidden',
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	meterFill: {
		height: 10,
		borderRadius: 5,
		backgroundColor: '#3ca607',
	},
	meterLegend: {
		flexDirection: 'row',
		justifyContent: 'space-between',
	},
	button: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	buttonOff: { opacity: 0.5 },
	buttonQuiet: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 10,
	},
}
