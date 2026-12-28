import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useCallback, useEffect, useState } from 'react'
import { copyLog, log, noteError } from './log'
import {
	getLog,
	getState,
	openOverlaySettings,
	setEnabled,
	setOptions,
} from './native'
import type { Snapshot } from './native'
import { bind, settings, update, useSettings } from './store'
import type { Settings as SettingsShape } from './store'

/**
 * Floating Bubbles settings.
 *
 * Plain rows on a dark page: a preview of the bubble at its real size, the switch that puts it on
 * screen, who it stands for, how big it is, how much of the chat the panel shows, the unread count,
 * the permission, and Copy log. There is no updates row.
 */

const BG = '#000000'
const CARD = '#16171a'
const DIVIDER = '#26282d'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const BLUE = '#5865f2'
const RED = '#f23f43'

/** Read at render time: the design module is not up when the bundle first loads. */
const design = () => (valenced as any).discord?.design?.Design

function SliderRow({
	label,
	hint,
	value,
	min,
	max,
	onChange,
}: {
	label: string
	hint?: string
	value: number
	min: number
	max: number
	onChange: (next: number) => void
}) {
	const RealSlider = design()?.Slider
	return (
		<View style={styles.sliderRow}>
			<View style={styles.sliderHead}>
				<Text style={styles.label}>{label}</Text>
				<Text style={styles.number}>{String(value)}</Text>
			</View>
			{hint ? <Text style={styles.hint}>{hint}</Text> : null}
			{RealSlider ? (
				<RealSlider
					{...({
						value,
						step: 1,
						minimumValue: min,
						maximumValue: max,
						minValue: min,
						maxValue: max,
						onValueChange: (next: number) => onChange(Math.round(next)),
						onChange: (next: number) => onChange(Math.round(next)),
						accessibilityLabel: label,
					} as any)}
				/>
			) : null}
		</View>
	)
}

function Row({
	label,
	hint,
	value,
	valueColor,
	first,
}: {
	label: string
	hint?: string
	value?: string
	valueColor?: string
	first?: boolean
}) {
	return (
		<View style={[styles.row, !first && styles.rowDivided]}>
			<View style={styles.rowText}>
				<Text style={styles.label}>{label}</Text>
				{hint ? <Text style={styles.hint}>{hint}</Text> : null}
			</View>
			{value ? (
				<Text style={[styles.value, valueColor ? { color: valueColor } : null]}>{value}</Text>
			) : null}
		</View>
	)
}

function SwitchRow({
	label,
	hint,
	value,
	onChange,
	first,
}: {
	label: string
	hint?: string
	value: boolean
	onChange: (next: boolean) => void
	first?: boolean
}) {
	return (
		<View style={[styles.row, !first && styles.rowDivided]}>
			<View style={styles.rowText}>
				<Text style={styles.label}>{label}</Text>
				{hint ? <Text style={styles.hint}>{hint}</Text> : null}
			</View>
			<Switch
				value={value}
				onValueChange={onChange}
				trackColor={{ false: '#3f4147', true: BLUE }}
				thumbColor="#ffffff"
			/>
		</View>
	)
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
		>
			<Text style={styles.buttonText}>{label}</Text>
		</Pressable>
	)
}

/** The bubble as it will sit on screen, at its real size. */
function Preview({
	size,
	badge,
	on,
	opacity,
}: {
	size: number
	badge: boolean
	on: boolean
	opacity: number
}) {
	const dot = Math.max(16, Math.round(size * 0.42))
	return (
		<View style={styles.preview}>
			<View style={styles.previewStage}>
				<View
					style={[
						styles.previewBubble,
						{
							width: size,
							height: size,
							borderRadius: size / 2,
							backgroundColor: `rgba(88, 101, 242, ${on ? opacity / 100 : 0.3})`,
						},
					]}
				>
					<View style={styles.previewHead} />
					<View style={styles.previewShoulders} />
					{badge ? (
						<View
							style={[
								styles.previewBadge,
								{
									minWidth: dot,
									height: dot,
									borderRadius: dot / 2,
									right: -Math.round(dot * 0.18),
									top: -Math.round(dot * 0.18),
								},
							]}
						>
							<Text style={styles.previewBadgeText}>2</Text>
						</View>
					) : null}
				</View>
			</View>
			<Text style={styles.previewCaption}>
				{on ? 'On screen, over every app' : 'Hidden'}
			</Text>
		</View>
	)
}

export default function SettingsPage({ api }: { api: any }) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const values = useSettings() as SettingsShape
	const [state, setState] = useState<Snapshot | null>(null)
	const [busy, setBusy] = useState(false)

	const refresh = useCallback(async () => {
		try {
			const next = await getState()
			setState(next)
			log(
				`state: enabled=${next.enabled} window=${next.window} panel=${next.panel} permission=${next.permission} channel=${next.channel}`,
			)
		} catch (error) {
			noteError('reading the state', error)
		}
	}, [])

	useEffect(() => {
		void refresh()
	}, [refresh])

	useEffect(() => {
		void setOptions({
			sizeDp: values.sizeDp,
			badge: values.badge,
			opacity: values.opacity,
			onlyUnread: values.onlyUnread,
			hideUntilMessage: values.hideUntilMessage,
		}).catch((error) => noteError('applying the options', error))
	}, [values.sizeDp, values.badge, values.opacity, values.onlyUnread, values.hideUntilMessage])

	const toggleBubble = useCallback(async (on: boolean) => {
		setBusy(true)
		try {
			const next = await setEnabled(on)
			setState(next)
			log(`bubble turned ${on ? 'on' : 'off'}`)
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
			copyLog('Floating Bubbles: the native log could not be read.')
		}
	}, [])

	const granted = state?.permission === true
	const packageName = state?.package || 'app.valenced'
	const onScreen = state?.window === true

	return (
		<View style={styles.page}>
			<ScrollView contentContainerStyle={styles.content}>
				<Text style={styles.title}>Floating Bubbles</Text>
				<Text style={styles.subtitle}>
					One bubble over every app, holding the chat you are in.
				</Text>

				<Preview
					size={values.sizeDp}
					badge={values.badge}
					opacity={values.opacity}
					on={values.bubble && onScreen}
				/>

				<Text style={styles.section}>Bubble</Text>
				<View style={styles.card}>
					<SwitchRow
						label="Show the bubble"
						hint="On top of every app while Discord is running."
						value={values.bubble}
						onChange={(next) => {
							update({ bubble: next })
							void toggleBubble(next)
						}}
						first
					/>
					<Row
						label="Pinned chat"
						hint="The most recent DM for now."
						value={state?.channel || 'Most recent DM'}
					/>
					<SliderRow
						label="Bubble size"
						value={values.sizeDp}
						min={40}
						max={72}
						onChange={(next) => update({ sizeDp: next })}
					/>
					<SliderRow
						label="Bubble opacity"
						hint="Fades the bubble's own skin. The picture and the count stay solid."
						value={values.opacity}
						min={0}
						max={100}
						onChange={(next) => update({ opacity: next })}
					/>
					<SwitchRow
						label="Show only with unread messages"
						hint="Off keeps the bubble on screen all the time."
						value={values.onlyUnread}
						onChange={(next) => update({ onlyUnread: next })}
					/>
					<SwitchRow
						label="Hide until a new message"
						hint="The panel's Hide bubble hides it for now and a new message brings it back. Off makes Hide turn the bubble off."
						value={values.hideUntilMessage}
						onChange={(next) => update({ hideUntilMessage: next })}
					/>
				</View>

				<Text style={styles.section}>Panel</Text>
				<View style={styles.card}>
					<SliderRow
						label="Messages shown"
						hint="How much of the chat the panel shows."
						value={values.messages}
						min={5}
						max={20}
						onChange={(next) => update({ messages: next })}
					/>
					<SwitchRow
						label="Stay open after sending"
						hint="Off closes the panel the moment a reply goes."
						value={values.stayOpen}
						onChange={(next) => update({ stayOpen: next })}
					/>
				</View>

				<Text style={styles.section}>Unread</Text>
				<View style={styles.card}>
					<SwitchRow
						label="Unread count"
						hint="The number on the bubble."
						value={values.badge}
						onChange={(next) => update({ badge: next })}
						first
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
				<Button label="Open Display over other apps" onPress={() => void allow()} />
				<Text style={styles.note}>
					Android gives this permission per app, so it has to be allowed for {packageName},
					not for the Discord app you also have installed.
				</Text>

				{state?.error ? <Text style={styles.error}>{state.error}</Text> : null}

				<Text style={styles.section}>Log</Text>
				<View style={styles.card}>
					<Pressable
						onPress={() => void copy()}
						accessibilityRole="button"
						accessibilityLabel="Copy log"
						style={({ pressed }) => [styles.row, pressed && styles.buttonPressed]}
					>
						<View style={styles.rowText}>
							<Text style={styles.label}>Copy log</Text>
							<Text style={styles.hint}>
								The native lines and this page's lines, on the clipboard.
							</Text>
						</View>
					</Pressable>
				</View>

				<Button label="Refresh status" onPress={() => void refresh()} />

				<Text style={styles.note}>
					The bubble lives in Discord's own process, so it goes away when Discord is
					closed or the plugin is turned off.
				</Text>
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: BG },
	content: { padding: 16, paddingBottom: 40, gap: 10 },
	title: { color: TEXT, fontSize: 22, fontWeight: '700' },
	subtitle: { color: MUTED, fontSize: 13 },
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
	},
	rowDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: DIVIDER },
	rowText: { flex: 1, gap: 2 },
	label: { color: TEXT, fontSize: 15 },
	hint: { color: MUTED, fontSize: 12 },
	value: { color: TEXT, fontSize: 13 },
	number: { color: MUTED, fontSize: 13 },
	sliderRow: { paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
	sliderHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
	preview: {
		backgroundColor: CARD,
		borderRadius: 14,
		paddingVertical: 18,
		alignItems: 'center',
		gap: 10,
	},
	previewStage: {
		height: 96,
		width: '100%',
		alignItems: 'center',
		justifyContent: 'center',
	},
	previewBubble: {
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 2,
		borderColor: '#ffffff',
	},
	previewHead: {
		width: 14,
		height: 14,
		borderRadius: 7,
		backgroundColor: '#ffffff',
		marginTop: 6,
	},
	previewShoulders: {
		width: 26,
		height: 14,
		borderTopLeftRadius: 13,
		borderTopRightRadius: 13,
		backgroundColor: '#ffffff',
		marginTop: 3,
	},
	previewBadge: {
		position: 'absolute',
		backgroundColor: RED,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 4,
	},
	previewBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '700' },
	previewCaption: { color: MUTED, fontSize: 12 },
	button: {
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderRadius: 10,
		backgroundColor: CARD,
		alignItems: 'center',
	},
	buttonPressed: { opacity: 0.7 },
	buttonText: { color: TEXT, fontSize: 14, fontWeight: '600' },
	note: { color: MUTED, fontSize: 12, lineHeight: 17 },
	error: { color: RED, fontSize: 12, lineHeight: 17 },
})
