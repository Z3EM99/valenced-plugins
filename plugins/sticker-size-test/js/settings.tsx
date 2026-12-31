import { AppState, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { copyLog, log, noteError } from './log'
import {
	getLog,
	getState,
	colorWheelOpen,
	openColorWheel,
	takeColorDarkness,
	openOverlaySettings,
	permissionReport,
	showBubble,
	takeColor,
	setEnabled,
	setOptions,
	setSettingsOpen,
} from './native'
import type { Snapshot } from './native'
import { bubbleOptions } from './look'
import { THEMES, bind, settings, update, useSettings } from './store'
import type { Settings as SettingsShape } from './store'

/**
 * Floating Bubbles settings.
 *
 * Plain rows on a dark page: a preview of the bubble at its real size, the switch that puts it on
 * screen, who it stands for, how big it is, how much of the chat the panel shows, the unread count,
 * the permission, and Copy log. There is no updates row.
 */

/**
 * The wait for the colour wheel's answer.
 *
 * Only one wheel can be on screen, so there is one waiter. It is kept outside the component on
 * purpose: the settings page re-renders while the wheel is open (the store updates, the preview
 * moves), and a wait that lived in an effect was torn down and rebuilt on every one of those
 * renders. A colour that arrived in that gap was read off the native side and then dropped, which
 * is how Use came to do nothing at all.
 */
let wheelTimer: ReturnType<typeof setInterval> | null = null
let wheelGiveUp: ReturnType<typeof setTimeout> | null = null
let wheelAnswer: ((colour: string) => void) | null = null
let wheelClosed: (() => void) | null = null

function stopWheelWait(): void {
	if (wheelTimer) clearInterval(wheelTimer)
	if (wheelGiveUp) clearTimeout(wheelGiveUp)
	wheelTimer = null
	wheelGiveUp = null
}

function waitForColour(answer: (colour: string) => void, dismissed: () => void): void {
	stopWheelWait()
	wheelAnswer = answer
	wheelClosed = dismissed
	// Two minutes of looking, then the page stops waiting on its own.
	wheelGiveUp = setTimeout(() => {
		stopWheelWait()
		wheelClosed?.()
	}, 120000)
	wheelTimer = setInterval(() => {
		void takeColor()
			.then(async (picked) => {
				if (picked !== null) {
					stopWheelWait()
					log(`colour wheel: the script took ${picked}`)
					wheelAnswer?.(picked)
					return
				}
				// Nothing picked: a wheel that is no longer on screen was cancelled, and a cancel
				// changes nothing at all.
				const open = await colorWheelOpen().catch(() => true)
				if (open) return
				stopWheelWait()
				log('colour wheel: closed without a colour, so nothing changes')
				wheelClosed?.()
			})
			.catch((error: unknown) => noteError('reading the picked colour', error))
	}, 250)
}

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
	// The number follows the finger locally; the setting is written once the finger stops, so a drag
	// never goes through the store or the bridge step by step.
	const [local, setLocal] = useState(value)
	const timer = useRef<any>(null)
	useEffect(() => {
		setLocal(value)
	}, [value])

	const commit = (next: number) => {
		if (timer.current) {
			clearTimeout(timer.current)
			timer.current = null
		}
		if (next !== value) onChange(next)
	}

	const live = (next: number) => {
		const rounded = Math.round(next)
		setLocal(rounded)
		if (timer.current) clearTimeout(timer.current)
		timer.current = setTimeout(() => commit(rounded), 250)
	}

	return (
		<View style={styles.sliderRow}>
			<View style={styles.sliderHead}>
				<Text style={styles.label}>{label}</Text>
				<Text style={styles.number}>{String(local)}</Text>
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
						onValueChange: live,
						onChange: live,
						onSlidingComplete: (next: number) => commit(Math.round(next)),
						onComplete: (next: number) => commit(Math.round(next)),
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


/**
 * A row with two named choices instead of a switch, so the pair reads as a pair: "Links" and "Real"
 * mean nothing on their own, and the hint says what each one costs.
 */
function ChoiceRow<T extends string>({
	label,
	hint,
	value,
	options,
	onChange,
	first,
}: {
	label: string
	hint?: string
	value: T
	options: { value: T; label: string }[]
	onChange: (next: T) => void
	first?: boolean
}) {
	return (
		<View style={[styles.row, !first && styles.rowDivided]}>
			<View style={styles.rowText}>
				<Text style={styles.label}>{label}</Text>
				{hint ? <Text style={styles.hint}>{hint}</Text> : null}
			</View>
			<View style={styles.chips}>
				{options.map((option) => {
					const on = option.value === value
					return (
						<Pressable
							key={option.value}
							onPress={() => onChange(option.value)}
							style={[styles.chip, on && styles.chipOn]}
						>
							<Text style={[styles.chipText, on && styles.chipTextOn]}>{option.label}</Text>
						</Pressable>
					)
				})}
			</View>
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

/** "#rrggbb" plus an alpha byte, for the native half, which takes colours as 32-bit ints. */
/** Hex to hue/saturation/brightness, and back, for the wheel. */
function hexToHsv(hex: string): { h: number; s: number; v: number } {
	const clean = (hex || '#000000').replace('#', '')
	const r = Number.parseInt(clean.slice(0, 2) || '0', 16) / 255
	const g = Number.parseInt(clean.slice(2, 4) || '0', 16) / 255
	const b = Number.parseInt(clean.slice(4, 6) || '0', 16) / 255
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const d = max - min
	let h = 0
	if (d !== 0) {
		if (max === r) h = ((g - b) / d) % 6
		else if (max === g) h = (b - r) / d + 2
		else h = (r - g) / d + 4
		h *= 60
		if (h < 0) h += 360
	}
	return { h: Math.round(h), s: Math.round(max === 0 ? 0 : (d / max) * 100), v: Math.round(max * 100) }
}

function hsvToHex(h: number, s: number, v: number): string {
	const sat = s / 100
	const val = v / 100
	const c = val * sat
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
	const m = val - c
	let r = 0
	let g = 0
	let b = 0
	if (h < 60) [r, g, b] = [c, x, 0]
	else if (h < 120) [r, g, b] = [x, c, 0]
	else if (h < 180) [r, g, b] = [0, c, x]
	else if (h < 240) [r, g, b] = [0, x, c]
	else if (h < 300) [r, g, b] = [x, 0, c]
	else [r, g, b] = [c, 0, x]
	const to = (n: number) =>
		Math.round((n + m) * 255)
			.toString(16)
			.padStart(2, '0')
	return `#${to(r)}${to(g)}${to(b)}`
}

/**
 * A colour: the hex box, and a round button that opens the native colour wheel.
 *
 * The wheel itself lives in the native half (an overlay view), because a drag inside this page
 * crosses into JS on every move and the dot trails the finger. Native reports the colour once, on
 * finger-up, and it is read back here.
 */
function ColourControl({
	label,
	hint,
	value,
	onChange,
	first,
	darkness = 50,
}: {
	label: string
	hint?: string
	value: string
	onChange: (next: string) => void
	first?: boolean
	/**
	 * Where the wheel's brightness slider starts. The text box's own text starts at 100: on the light
	 * box that row wants black, and 0 would hand back white.
	 */
	darkness?: number
}) {
	const [draft, setDraft] = useState(value)
	const [waiting, setWaiting] = useState(false)
	// The wheel's answer arrives long after the render that opened it, so it is read from a ref: a
	// stale closure here is another way for a picked colour to go nowhere.
	const onChangeRef = useRef(onChange)
	onChangeRef.current = onChange
	useEffect(() => {
		setDraft(value)
	}, [value])
	useEffect(() => stopWheelWait, [])

	// The brightness this row was left at last time, so the wheel reopens where he left it.
	const remembered = settings().wheelDarkness?.[label]
	const openWheel = () => {
		void openColorWheel(value, label, remembered ?? darkness)
			.then(() => {
				setWaiting(true)
				waitForColour(
					(picked) => {
						setWaiting(false)
						setDraft(picked)
						onChangeRef.current(picked)
						// Where he left the slider comes back with the colour, so the next visit to this
						// row opens there instead of at the default.
						void takeColorDarkness()
							.then((used) => {
								if (used === null) return
								update({ wheelDarkness: { ...(settings().wheelDarkness ?? {}), [label]: used } })
							})
							.catch((error: unknown) => noteError('reading the wheel brightness', error))
					},
					() => setWaiting(false),
				)
			})
			.catch((error: unknown) => noteError('opening the colour wheel', error))
	}

	return (
		<View style={[styles.colourRow, first ? null : styles.rowDivided]}>
			<View style={styles.colourTop}>
				<View style={styles.rowText}>
					<Text style={styles.label}>{label}</Text>
					{hint ? <Text style={styles.hint}>{hint}</Text> : null}
				</View>
				<TextInput
					value={draft}
					onChangeText={(next: string) => {
						setDraft(next)
						const clean = next.trim()
						if (/^#[0-9a-fA-F]{6}$/.test(clean)) onChange(clean.toLowerCase())
					}}
					autoCapitalize="none"
					autoCorrect={false}
					style={styles.hexField}
					placeholder="#rrggbb"
					placeholderTextColor={MUTED}
				/>
				<Pressable
					onPress={openWheel}
					accessibilityRole="button"
					accessibilityLabel={`Pick ${label} on the colour wheel`}
					style={styles.wheelButton}
				>
					<View style={[styles.wheelThumb, { backgroundColor: value }]} />
				</Pressable>
			</View>
			{waiting ? (
				<Text style={styles.hint}>Drag on the wheel over the app, and lift your finger to apply.</Text>
			) : null}
		</View>
	)
}

const SwatchRow = ColourControl
const ColourRow = ColourControl

/** The bubble as it will look at its real size. */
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
			<Text style={styles.previewCaption}>{on ? 'On screen, over every app' : 'Hidden'}</Text>
		</View>
	)
}

function PanelPreview({ values }: { values: SettingsShape }) {
	const width = Math.min(320, values.panelWidth)
	return (
		<View style={styles.panelStage}>
			<View
				style={[
					styles.panelPreview,
					{
						width,
						height: Math.min(300, values.panelHeight * 0.72),
						borderRadius: values.panelRadius,
						borderColor: values.panelBorder,
						backgroundColor: values.panelBg,
						opacity: 0.98,
					},
				]}
			>
				{values.showHeader ? (
					<View style={styles.panelHeader}>
						{values.showAvatar ? (
							<View style={[styles.panelFace, { backgroundColor: values.panelMine }]} />
						) : null}
						<Text
							style={[styles.panelName, { color: values.panelName, fontSize: values.nameSize + 4 }]}
							numberOfLines={1}
						>
							Layla
						</Text>
						{values.showHide ? (
							<Text style={[styles.panelChip, { color: values.panelText }]}>Hide bubble</Text>
						) : null}
						{values.showClose ? (
							<Text style={[styles.panelClose, { color: values.panelText }]}>✕</Text>
						) : null}
					</View>
				) : null}
				<View style={styles.panelMessages}>
					<View style={{ marginBottom: values.gap }}>
						<Text style={{ color: values.panelName, fontSize: values.nameSize }}>Layla</Text>
						<Text style={{ color: values.panelOther, fontSize: values.msgSize }}>
							Are you free tonight?
						</Text>
					</View>
					<View>
						<Text style={{ color: values.panelName, fontSize: values.nameSize }}>You</Text>
						<Text style={{ color: values.panelMine, fontSize: values.msgSize }}>
							After eight, yes.
						</Text>
					</View>
				</View>
				<View style={styles.panelRow}>
					<View style={[styles.panelField, { backgroundColor: values.fieldColor }]}>
						<Text style={{ color: values.fieldText || values.panelText, fontSize: values.msgSize }}>
							Message
						</Text>
					</View>
					<View style={[styles.panelSend, { backgroundColor: values.sendColor }]}>
						<Text style={[styles.panelSendText, { fontSize: values.msgSize }]}>Send</Text>
					</View>
				</View>
			</View>
			<Text style={styles.previewCaption}>The panel as it will look</Text>
		</View>
	)
}

/** The panel designer: a page of its own, opened from the main settings page. */
function DesignerPage({ values, onBack }: { values: SettingsShape; onBack: () => void }) {
	const pickTheme = (id: string) => {
		const theme = THEMES.find((entry) => entry.id === id)
		if (!theme) return
		update({ ...theme.colours, theme: id })
	}

	return (
		<ScrollView contentContainerStyle={styles.content}>
			<Pressable onPress={onBack} accessibilityRole="button" style={styles.backRow}>
				<Text style={styles.backText}>‹ Settings</Text>
			</Pressable>
			<Text style={styles.title}>Panel designer</Text>
			<Text style={styles.subtitle}>Every part of the panel, and the preview follows as you go.</Text>

			<PanelPreview values={values} />

			<Text style={styles.section}>Theme</Text>
			<View style={styles.card}>
				<View style={styles.themeRow}>
					{THEMES.map((theme) => (
						<Pressable
							key={theme.id}
							onPress={() => pickTheme(theme.id)}
							style={[styles.themeChip, values.theme === theme.id ? styles.themeChipOn : null]}
						>
							<Text
								style={[
									styles.themeChipText,
									values.theme === theme.id ? styles.themeChipTextOn : null,
								]}
							>
								{theme.label}
							</Text>
						</Pressable>
					))}
					<View style={[styles.themeChip, values.theme === 'custom' ? styles.themeChipOn : null]}>
						<Text
							style={[
								styles.themeChipText,
								values.theme === 'custom' ? styles.themeChipTextOn : null,
							]}
						>
							Custom
						</Text>
					</View>
				</View>
				<Text style={styles.hint}>
					Picking a theme fills the colours below. Changing any colour makes it Custom.
				</Text>
			</View>

			<Text style={styles.section}>Background</Text>
			<View style={styles.card}>
				<View style={styles.row}>
					<View style={styles.rowText}>
						<Text style={styles.label}>Picture link</Text>
						<Text style={styles.hint}>A link to an image, drawn behind the panel.</Text>
					</View>
					<TextInput
						value={values.bgImage}
						onChangeText={(next: string) => update({ bgImage: next.trim() })}
						autoCapitalize="none"
						autoCorrect={false}
						style={styles.linkField}
						placeholder="https://"
						placeholderTextColor={MUTED}
					/>
				</View>
				<SliderRow
					label="Picture blur"
					value={values.bgBlur}
					min={0}
					max={40}
					onChange={(next) => update({ bgBlur: next })}
				/>
				<SliderRow
					label="Picture dim"
					hint="Darkens the picture so the text stays readable."
					value={values.bgDim}
					min={0}
					max={100}
					onChange={(next) => update({ bgDim: next })}
				/>
				<SwitchRow
					label="Glass tint"
					hint="The soft glass shading over the background."
					value={values.glass}
					onChange={(next) => update({ glass: next })}
				/>
			</View>

			<Text style={styles.section}>Colours</Text>
			<View style={styles.card}>
				<ColourRow
					label="Panel"
					value={values.panelBg}
					onChange={(next) => update({ panelBg: next, theme: 'custom' })}
					first
				/>
				<ColourRow
					label="Border"
					value={values.panelBorder}
					onChange={(next) => update({ panelBorder: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Text"
					value={values.panelText}
					onChange={(next) => update({ panelText: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Name"
					hint="The other person's name in the header and above each message."
					value={values.panelName}
					onChange={(next) => update({ panelName: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Your name on messages"
					hint="The name above your own messages, apart from the header name."
					value={values.panelNameMine}
					onChange={(next) => update({ panelNameMine: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Their name on messages"
					hint="The name above their messages, apart from the header name."
					value={values.panelNameOther}
					onChange={(next) => update({ panelNameOther: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Your messages"
					value={values.panelMine}
					onChange={(next) => update({ panelMine: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Their messages"
					value={values.panelOther}
					onChange={(next) => update({ panelOther: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Send button"
					value={values.sendColor}
					onChange={(next) => update({ sendColor: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Send button text"
					value={values.sendText}
					onChange={(next) => update({ sendText: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Text box"
					value={values.fieldColor}
					onChange={(next) => update({ fieldColor: next, theme: 'custom' })}
				/>
				<ColourRow
					label="Text box text"
					value={values.fieldText}
					darkness={100}
					onChange={(next) => update({ fieldText: next, theme: 'custom' })}
				/>
			</View>

			<Text style={styles.section}>Shape</Text>
			<View style={styles.card}>
				<SliderRow
					label="Corner radius"
					value={values.panelRadius}
					min={0}
					max={40}
					onChange={(next) => update({ panelRadius: next })}
				/>
				<SliderRow
					label="Panel width"
					value={values.panelWidth}
					min={220}
					max={420}
					onChange={(next) => update({ panelWidth: next })}
				/>
				<SliderRow
					label="Panel height"
					value={values.panelHeight}
					min={240}
					max={640}
					onChange={(next) => update({ panelHeight: next })}
				/>
			</View>

			<Text style={styles.section}>Text</Text>
			<View style={styles.card}>
				<SliderRow
					label="Message size"
					value={values.msgSize}
					min={9}
					max={22}
					onChange={(next) => update({ msgSize: next })}
				/>
				<SliderRow
					label="Sticker size"
					value={values.stickerSize}
					min={24}
					max={64}
					onChange={(next) => update({ stickerSize: next })}
				/>
				<SliderRow
					label="Emoji size"
					value={values.emojiSize}
					min={24}
					max={64}
					onChange={(next) => update({ emojiSize: next })}
				/>
				<SliderRow
					label="Name size"
					value={values.nameSize}
					min={8}
					max={20}
					onChange={(next) => update({ nameSize: next })}
				/>
				<SliderRow
					label="Spacing between messages"
					value={values.gap}
					min={0}
					max={24}
					onChange={(next) => update({ gap: next })}
				/>
			</View>

			<Text style={styles.section}>Header</Text>
			<View style={styles.card}>
				<SwitchRow
					label="Show the header"
					value={values.showHeader}
					onChange={(next) => update({ showHeader: next })}
					first
				/>
				<SwitchRow
					label="Show the picture"
					value={values.showAvatar}
					onChange={(next) => update({ showAvatar: next })}
				/>
				<SwitchRow
					label="Show the X"
					value={values.showClose}
					onChange={(next) => update({ showClose: next })}
				/>
				<SwitchRow
					label="Show the Hide bubble button"
					value={values.showHide}
					onChange={(next) => update({ showHide: next })}
				/>
			</View>

			<Text style={styles.section}>Messages</Text>
			<View style={styles.card}>
				<SwitchRow
					label="Picture beside the message"
					hint="Off puts the name above the text, as now."
					value={values.avatarBeside}
					onChange={(next) => update({ avatarBeside: next })}
					first
				/>
			</View>

			<Text style={styles.section}>Position</Text>
			<View style={styles.card}>
				<SwitchRow
					label="Remember where I put the panel"
					hint="Off opens the panel beside the bubble every time."
					value={values.rememberPanel}
					onChange={(next) => update({ rememberPanel: next })}
					first
				/>
			</View>

			<Button
				label="Reset the panel to its default look"
				onPress={() => {
					const theme = THEMES.find((entry) => entry.id === 'glass')
					if (theme) update({ ...theme.colours, theme: 'glass', panelRadius: 22, panelWidth: 320, panelHeight: 380, msgSize: 13, nameSize: 11, stickerSize: 34, emojiSize: 34, gap: 6, bgImage: '', bgBlur: 0, bgDim: 40, showHeader: true, showAvatar: true, showClose: true, showHide: true })
				}}
			/>
		</ScrollView>
	)
}

export default function SettingsPage({ api }: { api: any }) {
	// The bubble hides while Discord is in front; this page is the exception, because the preview
	// at the top needs it on screen.
	useEffect(() => {
		setSettingsOpen(true).catch((error) => noteError('telling the native half the page is open', error))
		return () => {
			setSettingsOpen(false).catch((error) =>
				noteError('telling the native half the page is closed', error),
			)
		}
	}, [])

	if (api?.jsonStorage) bind(api.jsonStorage)
	const values = useSettings() as SettingsShape
	const [state, setState] = useState<Snapshot | null>(null)
	const [busy, setBusy] = useState(false)
	// Which of the two pages this component is showing: the settings themselves, or the designer.
	const [page, setPage] = useState<'main' | 'designer'>('main')

	const refresh = useCallback(async () => {
		try {
			const next = await getState()
			setState(next)
			log(
				`state: enabled=${next.enabled} window=${next.window} panel=${next.panel} ` +
					`permission=${next.permission} stored switch=${settings().bubble}`,
			)
		} catch (error) {
			noteError('reading the state', error)
		}
	}, [])

	// The permission is Android's answer, and it can only change while another app is on screen: the
	// row has to stop saying Not allowed the moment he comes back from granting it.
	useEffect(() => {
		let subscription: { remove?: () => void } | null = null
		const onAppState = (next: string) => {
			if (next === 'active') void refresh()
		}
		try {
			subscription = AppState.addEventListener('change', onAppState) as unknown as { remove?: () => void }
		} catch (error) {
			noteError('watching the app state for the permission', error)
		}
		return () => {
			try {
				if (subscription?.remove) {
					subscription.remove()
				} else {
					;(AppState as unknown as { removeEventListener?: (type: string, handler: unknown) => void })
						.removeEventListener?.('change', onAppState)
				}
			} catch (error) {
				noteError('letting go of the app state listener', error)
			}
		}
	}, [refresh])

	useEffect(() => {
		void refresh()
	}, [refresh])

	useEffect(() => {
		void setOptions(bubbleOptions(values)).catch((error) =>
			noteError('applying the options', error),
		)
	}, [
		values.sizeDp,
		values.badge,
		values.opacity,
		values.onlyUnread,
		values.hideUntilMessage,
		values.autoHideInDiscord,
		values.ringOn,
		values.ringColor,
		values.ringOpacity,
		values.theme,
		values.panelBg,
		values.panelBorder,
		values.panelText,
		values.panelName,
		values.panelMine,
		values.panelOther,
		values.panelRadius,
		values.panelWidth,
		values.panelHeight,
		values.msgSize,
		values.nameSize,
		values.stickerSize,
		values.emojiSize,
		values.gap,
		values.sendColor,
		values.sendText,
		values.fieldColor,
		values.showHeader,
		values.showAvatar,
		values.showClose,
		values.showHide,
		values.avatarBeside,
		values.panelNameMine,
		values.panelNameOther,
		values.rememberPanel,
		values.bgImage,
		values.bgBlur,
		values.bgDim,
		values.glass,
	])

	// The bubble can be hidden from the panel or by the switch; this puts it back either way.
	const bringBack = useCallback(async () => {
		const hadOnlyUnread = values.onlyUnread
		// A bring-back that leaves the bubble hidden would be worse than no button: the unread rule
		// goes off with it, and the switch above follows so the page tells the truth.
		update({ bubble: true, onlyUnread: false })
		try {
			const next = await showBubble()
			setState(next)
			if (hadOnlyUnread) {
				log('asked for the bubble back by hand; "show only with unread" is off now, so it stays on screen')
			} else {
				log('asked for the bubble back by hand')
			}
		} catch (error) {
			noteError('bringing the bubble back', error)
		}
	}, [values.onlyUnread])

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
		// The report first, on its own line: what the button has to work with, before anything is
		// started. If the screen still does not open, this line says whether there was an activity to
		// start it from at all.
		try {
			log(await permissionReport())
		} catch (error) {
			noteError('reading the permission report', error)
		}
		try {
			await openOverlaySettings()
			log('asked Android for the Display over other apps screen')
		} catch (error) {
			noteError('opening the permission screen', error)
		}
	}, [])

	// The same line once when the page opens without the permission, so a log taken straight after
	// installing already says what the button is up against.
	const reported = useRef(false)
	useEffect(() => {
		if (state?.permission !== false || reported.current) return
		reported.current = true
		void permissionReport()
			.then((line) => log(line))
			.catch((error) => noteError('reading the permission report', error))
	}, [state?.permission])

	const copy = useCallback(async () => {
		try {
			copyLog(await getLog())
		} catch (error) {
			noteError('reading the log', error)
			copyLog('Test: the native log could not be read.')
		}
	}, [])

	const granted = state?.permission === true
	const packageName = state?.package || 'app.valenced'
	const onScreen = state?.window === true

	if (page === 'designer') {
		return <DesignerPage values={values} onBack={() => setPage('main')} />
	}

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
						label="Hide the bubble while Discord is open"
						hint="Off keeps the bubble on screen everywhere, which is the default."
						value={values.autoHideInDiscord}
						onChange={(next) => update({ autoHideInDiscord: next })}
					/>
					<SwitchRow
						label="Show only with unread messages"
						hint="Off keeps the bubble on screen all the time."
						value={values.onlyUnread}
						onChange={(next) => update({ onlyUnread: next })}
					/>
					<SwitchRow
						label="Ring around the bubble"
						hint="A thin ring that keeps the bubble's edge visible on any wallpaper."
						value={values.ringOn}
						onChange={(next) => update({ ringOn: next })}
					/>
					<SwatchRow label="Ring colour" value={values.ringColor} onChange={(next) => update({ ringColor: next })} />
					<SliderRow
						label="Ring opacity"
						hint="How strong the ring is, apart from its colour."
						value={values.ringOpacity}
						min={0}
						max={100}
						onChange={(next) => update({ ringOpacity: next })}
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
						hint="How much of the chat the panel shows, up to a hundred."
						value={values.messages}
						min={10}
						max={100}
						onChange={(next) => update({ messages: next })}
					/>
					<SwitchRow
						label="Stay open after sending"
						hint="Off closes the panel the moment a reply goes."
						value={values.stayOpen}
						onChange={(next) => update({ stayOpen: next })}
					/>
				</View>

				<Text style={styles.section}>Sending</Text>
				<View style={styles.card}>
					<ChoiceRow
						label="Send emoji and stickers as"
						hint="Links work on every account. Real sends the sticker itself and the emoji markup, which needs Nitro; if Discord refuses it, the link goes instead."
						value={values.sendReal ? 'real' : 'link'}
						options={[
							{ value: 'link', label: 'Links' },
							{ value: 'real', label: 'Real' },
						]}
						onChange={(next) => update({ sendReal: next === 'real' })}
						first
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

				<Text style={styles.section}>Panel look</Text>
				<Button label="Open the panel designer" onPress={() => setPage('designer')} />
				<Button label="Bring the bubble back" onPress={() => void bringBack()} />

				<Text style={styles.section}>Permission</Text>
				<View style={styles.card}>
					<Row
						label="Display over other apps"
						value={granted ? 'Allowed' : 'Not allowed'}
						valueColor={granted ? TEXT : RED}
						first
					/>
				</View>
				<Button label="Open Display over other apps" onPress={() => void allow()} />
				<Text style={styles.note}>
					Android gives this permission per app, so it has to be allowed for {packageName},
					not for the Discord app you also have installed.
				</Text>
				<Text style={styles.note}>
					If the screen does not open, this path always works: Android Settings
					{' > '}Apps{' > '}
					{packageName}
					{' > '}Display over other apps.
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


				<Text style={styles.note}>
					The bubble lives in Discord's own process, so it goes away when Discord is
					closed or the plugin is turned off.
				</Text>
			</ScrollView>
		</View>
	)
}

/**
 * The page's styles, built the first time it draws.
 *
 * The client evaluates this file before its own modules are up, so StyleSheet.create cannot run
 * here: it would freeze whatever StyleSheet was at that instant. The values are plain, and the
 * page reads them through a proxy that builds them once, on the first row that needs one.
 */
const buildStyleValues = () => ({
	wheelButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: '#ffffff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
	wheelButtonOn: { borderColor: BLUE },
	wheelThumb: { width: 34, height: 34, borderRadius: 17 },
	wheelDot: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: '#00000066' },
	wheelOpen: { marginTop: 10, borderRadius: 12, backgroundColor: '#101114', padding: 8 },
	// The dot that shows where the finger is picking: white ring, the chosen colour inside, and a
	// dark rim so it stays visible over pale and dark parts of the wheel alike.
	wheelMarker: {
		position: 'absolute',
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 3,
		backgroundColor: '#00000066',
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000000',
		shadowOpacity: 0.5,
		shadowRadius: 3,
		shadowOffset: { width: 0, height: 1 },
		elevation: 4,
	},
	wheelMarkerInner: { width: 10, height: 10, borderRadius: 5 },
	chips: { flexDirection: 'row', gap: 6 },
	chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#3f4147' },
	chipOn: { borderColor: BLUE, backgroundColor: '#5865f222' },
	chipText: { color: MUTED, fontSize: 13, fontWeight: '600' },
	chipTextOn: { color: TEXT },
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
	rowDivided: { borderTopWidth: hairline(), borderTopColor: DIVIDER },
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
	colourRow: { paddingVertical: 12, paddingHorizontal: 14 },
	colourTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
	swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
	hexField: {
		minWidth: 92,
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 8,
		backgroundColor: CARD,
		borderWidth: 1,
		borderColor: DIVIDER,
		color: TEXT,
		fontSize: 13,
	},
	linkField: {
		minWidth: 150,
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 8,
		backgroundColor: CARD,
		borderWidth: 1,
		borderColor: DIVIDER,
		color: TEXT,
		fontSize: 12,
	},
	backRow: { paddingVertical: 6, marginBottom: 4 },
	backText: { color: BLUE, fontSize: 15 },
	themeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	themeChip: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 14,
		borderWidth: 1,
		borderColor: DIVIDER,
	},
	themeChipOn: { borderColor: BLUE, backgroundColor: 'rgba(88,101,242,0.18)' },
	themeChipText: { color: MUTED, fontSize: 13 },
	themeChipTextOn: { color: TEXT },
	panelStage: { alignItems: 'center', marginVertical: 14 },
	panelPreview: { borderWidth: 1, padding: 12, overflow: 'hidden' },
	panelHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
	panelFace: { width: 26, height: 26, borderRadius: 13, marginRight: 8 },
	panelName: { fontWeight: '700', flex: 1 },
	panelChip: { fontSize: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' },
	panelClose: { fontSize: 13, marginLeft: 8 },
	panelMessages: { flex: 1 },
	panelRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 },
	panelField: { flex: 1, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
	panelSend: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
	panelSendText: { color: '#ffffff', fontWeight: '700' },
	swatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'transparent' },
	swatchOn: { borderColor: BLUE },
	wheelChip: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#6b6f78', backgroundColor: '#101114' },
	picker: { marginTop: 10, borderRadius: 10, backgroundColor: '#101114', paddingHorizontal: 4, paddingBottom: 4 },
	pickerHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
	pickerSwatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: DIVIDER },
	buttonPressed: { opacity: 0.7 },
	buttonText: { color: TEXT, fontSize: 14, fontWeight: '600' },
	note: { color: MUTED, fontSize: 12, lineHeight: 17 },
	error: { color: RED, fontSize: 12, lineHeight: 17 },
})

/** One device pixel, read when the styles are built rather than when this file loads. */
function hairline(): number {
	try {
		const width = StyleSheet?.hairlineWidth
		return typeof width === 'number' && width > 0 ? width : 1
	} catch {
		return 1
	}
}

let builtStyles: any = null

const styles = new Proxy({} as Record<string, any>, {
	get(_target, key) {
		if (!builtStyles) {
			try {
				const values = buildStyleValues()
				builtStyles = StyleSheet?.create ? StyleSheet.create(values) : values
			} catch {
				builtStyles = styleValues
			}
		}
		return builtStyles[key]
	},
})
