import { useCallback, useEffect, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	View,
} from 'react-native'
import { copyLog, log, noteError } from './log'
import {
	getLog,
	getState,
	openOverlaySettings,
	setEnabled as setEnabledNative,
} from './native'
import type { Snapshot } from './native'

const BG = '#000000'
const CARD = '#1a1b1e'
const DIVIDER = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const BLUE = '#5865f2'
const RED = '#f23f43'

/**
 * Chat Bubbles, proof of concept.
 *
 * The build answers one question: whether a Valenced plugin can put a window over other apps.
 * The screen is deliberately plain - a switch, the permission state, and Copy log. The real
 * settings page waits until the answer is in.
 */

function Row({
	label,
	value,
	valueColor,
	first,
}: {
	label: string
	value: string
	valueColor?: string
	first?: boolean
}) {
	return (
		<View style={[styles.row, !first && styles.rowDivided]}>
			<Text style={styles.label}>{label}</Text>
			<Text style={[styles.value, valueColor ? { color: valueColor } : null]}>
				{value}
			</Text>
		</View>
	)
}

function Button({
	label,
	onPress,
	tone,
}: {
	label: string
	onPress: () => void
	tone?: 'primary' | 'plain'
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			style={({ pressed }) => [
				styles.button,
				tone === 'primary' && styles.buttonPrimary,
				pressed && styles.buttonPressed,
			]}
		>
			<Text style={styles.buttonText}>{label}</Text>
		</Pressable>
	)
}

function Settings() {
	const [state, setState] = useState<Snapshot | null>(null)
	const [busy, setBusy] = useState(false)

	const refresh = useCallback(async () => {
		try {
			const next = await getState()
			setState(next)
			log(
				`state: enabled=${next.enabled} window=${next.window} permission=${next.permission} package=${next.package}`,
			)
		} catch (error) {
			noteError('reading the state', error)
		}
	}, [])

	useEffect(() => {
		void refresh()
	}, [refresh])

	const toggle = useCallback(async (value: boolean) => {
		setBusy(true)
		try {
			const next = await setEnabledNative(value)
			setState(next)
			log(`switch turned ${value ? 'on' : 'off'}`)
			// The window is added on the UI thread just after this call returns, so the
			// status row is read again once it has had a moment to happen.
			setTimeout(() => {
				void refresh()
			}, 700)
		} catch (error) {
			noteError('turning the bubble on or off', error)
		} finally {
			setBusy(false)
		}
	}, [refresh])

	const allow = useCallback(async () => {
		try {
			await openOverlaySettings()
			log('asked Android for the Display over other apps screen')
		} catch (error) {
			noteError('opening the permission screen', error)
		}
	}, [])

	const copy = useCallback(async () => {
		try {
			copyLog(await getLog())
		} catch (error) {
			noteError('reading the log', error)
			copyLog('Chat Bubbles: the native log could not be read.')
		}
	}, [])

	const granted = state?.permission === true
	const packageName = state?.package || 'app.valenced'

	return (
		<View style={styles.page}>
			<ScrollView contentContainerStyle={styles.content}>
				<Text style={styles.title}>Chat Bubbles</Text>
				<Text style={styles.subtitle}>
					Proof of concept: one bubble that stays on screen over other apps.
				</Text>

				<Text style={styles.section}>Bubble</Text>
				<View style={styles.card}>
					<View style={[styles.row, styles.rowDivided]}>
						<View style={styles.rowText}>
							<Text style={styles.label}>Floating bubble</Text>
							<Text style={styles.hint}>
								Shows the round bubble on top of every app while Discord is
								running.
							</Text>
						</View>
						<Switch
							value={state?.enabled === true}
							disabled={busy}
							onValueChange={(value: boolean) => {
								void toggle(value)
							}}
							trackColor={{ false: '#3f4147', true: BLUE }}
							thumbColor="#ffffff"
						/>
					</View>
					<Row
						label="Bubble on screen"
						value={state?.window ? 'Yes' : 'No'}
						valueColor={state?.window ? TEXT : MUTED}
					/>
				</View>

				<Text style={styles.section}>Permission</Text>
				<View style={styles.card}>
					<Row
						label="Display over other apps"
						value={granted ? 'Allowed' : 'Not allowed'}
						valueColor={granted ? TEXT : RED}
						first
					/>
					<Row label="App the grant belongs to" value={packageName} />
				</View>

				<Button label="Open Display over other apps" onPress={() => void allow()} tone="primary" />
				<Text style={styles.note}>
					Android gives this permission per app, so it has to be allowed for{' '}
					{packageName}, not for the Discord app you also have installed.
				</Text>

				{state?.error ? (
					<Text style={[styles.note, { color: RED }]}>{state.error}</Text>
				) : null}

				<Text style={styles.section}>Log</Text>
				<View style={styles.row}>
					<View style={styles.rowText}>
						<Text style={styles.label}>Copy log</Text>
						<Text style={styles.hint}>
							The native lines and this page's lines, on the clipboard.
						</Text>
					</View>
					<Button label="Copy" onPress={() => void copy()} tone="plain" />
				</View>
				<Button label="Refresh status" onPress={() => void refresh()} tone="plain" />

				<Text style={styles.note}>
					The bubble lives in Discord's own process, so it goes away when Discord is
					closed or the plugin is turned off. This build has no chat in it yet.
				</Text>
			</ScrollView>
		</View>
	)
}

export default plugin({
	start() {
		log('plugin started')
	},

	SettingsComponent() {
		return <Settings />
	},
})

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: BG },
	content: { padding: 16, paddingBottom: 40, gap: 10 },
	title: { color: TEXT, fontSize: 22, fontWeight: '700' },
	subtitle: { color: MUTED, fontSize: 13, marginBottom: 6 },
	section: {
		color: MUTED,
		fontSize: 12,
		fontWeight: '600',
		textTransform: 'uppercase',
		marginTop: 10,
	},
	card: { backgroundColor: CARD, borderRadius: 12, overflow: 'hidden' },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 12,
		gap: 12,
		backgroundColor: CARD,
		borderRadius: 12,
	},
	rowDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: DIVIDER },
	rowText: { flex: 1, gap: 2 },
	label: { color: TEXT, fontSize: 15 },
	hint: { color: MUTED, fontSize: 12 },
	value: { fontSize: 13 },
	button: {
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 10,
		backgroundColor: CARD,
		alignItems: 'center',
	},
	buttonPrimary: { backgroundColor: BLUE },
	buttonPressed: { opacity: 0.7 },
	buttonText: { color: TEXT, fontSize: 14, fontWeight: '600' },
	note: { color: MUTED, fontSize: 12, lineHeight: 17 },
})
