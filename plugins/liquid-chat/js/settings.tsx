import { useState } from 'react'
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native'
import {
	COLOURS,
	DefaultSettings,
	STRENGTH_PRESETS,
	TINT_CHOICES,
	buildGlass,
	clamp,
	replyBannerStyle,
	hslToHex,
	levelFor,
	normaliseHex,
	presetFor,
} from './glass'
import { copyLog, logLines, record } from './log'
import type { PluginApi } from '@valenced/plugins/types'
import type { ReactElement, ReactNode } from 'react'
import type { ViewStyle } from 'react-native'
import type { Colour, Settings, Strength } from './glass'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet and reading them throws. That throw
 * happened before start() ran, which is why the plugin never logged a line and
 * never showed its gear. Every design component below is therefore resolved
 * when the screen draws, not when the module is evaluated.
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

const Slider = (props: any) => {
	const Real = design().Slider
	return <Real {...props} />
}

const TableRadioGroup = (props: any) => {
	const Real = design().TableRadioGroup
	return <Real {...props} />
}

const TableRadioRow = (props: any) => {
	const Real = design().TableRadioRow
	return <Real {...props} />
}

type Props = { api: PluginApi<{ jsonStorage: Settings }> }


export default function SettingsComponent(props: Props) {
	// A settings screen that throws takes the whole plugin row down with it, so
	// the screen draws a plain message instead of letting the error escape.
	try {
		return <SettingsScreen {...props} />
	} catch (error) {
		return (
			<Page>
				<View style={styles.page}>
					<Text variant="text-md/semibold" color="text-default">
						Liquid Chat
					</Text>
					<Text variant="text-sm/medium" color="text-muted">
						The settings screen could not be drawn: {String(error)}
					</Text>
				</View>
			</Page>
		)
	}
}

function SettingsScreen({ api }: Props) {
	const settings: Settings = { ...DefaultSettings, ...api.jsonStorage.use() }
	const reply = { ...DefaultSettings.reply, ...(settings.reply ?? {}) }
	const set = (patch: Partial<Settings>) =>
		api.jsonStorage.set({ ...settings, ...patch })

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<PillRow
						label="Strength"
						options={STRENGTH_PRESETS.map(preset => [preset.value, preset.label])}
						value={presetFor(settings.strength) ?? ''}
						onPick={value => set({ strength: levelFor(value as Strength) })}
					/>

					<View style={styles.card}>
						<SliderRow
							label="Strength"
							value={settings.strength}
							max={100}
							onChange={strength => set({ strength })}
						/>
						<Preview settings={settings} />
					</View>

					<PillRow
						label="Colour preset"
						options={COLOURS.map(([value, label]) => [value, label])}
						value={settings.colour}
						onPick={value => set({ colour: value as Colour })}
					/>

					<View style={styles.note}>
						<Text variant="text-md/semibold" color="text-default">
							This phone
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Android can not blur what sits behind the message bar, so Blur
							thickens the glass tint in the colour you picked instead of washing
							the bar white. It runs from 0 to 100.
						</Text>
					</View>

					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							Fine tuning
						</Text>
						<SliderRow
							label="Opacity"
							value={settings.opacity}
							max={100}
							onChange={opacity => set({ opacity })}
						/>
						<ColourPicker
							value={settings.veilColour}
							onPick={value => set({ veilColour: value })}
						/>
						<SliderRow
							label="Blur"
							value={settings.blur}
							max={100}
							onChange={blur => set({ blur })}
						/>
						<SliderRow
							label="Corner radius"
							value={settings.corner}
							max={28}
							onChange={corner => set({ corner })}
						/>
						<SliderRow
							label="Highlight"
							value={settings.highlight}
							max={100}
							onChange={highlight => set({ highlight })}
						/>
						<SliderRow
							label="Border"
							value={settings.border}
							max={100}
							onChange={border => set({ border })}
						/>
						<SliderRow
							label="Shadow"
							value={settings.shadow}
							max={100}
							onChange={shadow => set({ shadow })}
						/>
						<Preview settings={settings} />
					</View>

					<PhotoCard settings={settings} set={set} />

					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							Reply
						</Text>
						<Text variant="text-xs/medium" color="text-muted">
							The banner that sits on top of the bar while you are replying. It
							uses the same glass, with its own tint, so reply mode can read
							differently from the bar under it.
						</Text>
						<SliderRow
							label="Reply strength"
							value={reply.strength}
							max={100}
							onChange={strength => set({ reply: { ...reply, strength } })}
						/>
						<SliderRow
							label="Reply opacity"
							value={reply.opacity}
							max={100}
							onChange={opacity => set({ reply: { ...reply, opacity } })}
						/>
						<ColourPicker
							label="Reply colour"
							value={reply.veilColour}
							onPick={veilColour => set({ reply: { ...reply, veilColour } })}
						/>
						<Preview settings={settings} reply />
					</View>

					<LogCard />
					<ReloadCard />
				</View>
			</ScrollView>
		</Page>
	)
}

/** Plain buttons, so a control never depends on a component that may be missing. */
function PillRow({
	label,
	options,
	value,
	onPick,
}: {
	label: string
	options: Array<[string, string]>
	value: string
	onPick: (value: string) => void
}) {
	return (
		<View style={styles.pillWrap}>
			<Text variant="text-sm/semibold" color="text-default">
				{label}
			</Text>
			<View style={styles.buttonRow}>
				{options.map(([optionValue, optionLabel]) => (
					<Pressable
						key={optionValue}
						style={[styles.button, value === optionValue ? styles.buttonOn : null]}
						onPress={() => {
							record('log', `tapped ${label}: ${optionLabel}`)
							onPick(optionValue)
						}}
					>
						<Text variant="text-sm/medium" color="text-default">
							{optionLabel}
						</Text>
					</Pressable>
				))}
			</View>
		</View>
	)
}

/** The quick colours beside the wheel, the first one follows the preset. */
/** The quick colours beside the wheel. White is left out: the wheel reaches it. */
const SWATCHES = TINT_CHOICES.filter(([hex]) => hex !== '#ffffff')

const RAINBOW = ['#ff3b30', '#ffcc00', '#34c759', '#32ade6', '#5856d6', '#ff2d95']

const WHEEL_RINGS = 6
const WHEEL_SECTORS = 20
const WHEEL_SIZE = 288

/**
 * The glass tint: the quick swatches with the rainbow in the first row, a hex
 * field, and the big round wheel the rainbow opens. Everything is a plain
 * Pressable, so a tap always lands.
 */
function ColourPicker({
	value,
	onPick,
	label = 'Glass colour',
}: {
	value: string
	onPick: (value: string) => void
	label?: string
}) {
	const [typed, setTyped] = useState('')
	const [wheel, setWheel] = useState(false)
	const chosen = value && value !== 'auto' ? value.toLowerCase() : ''
	const [first, ...rest] = SWATCHES

	const swatch = (hex: string, label: string) => (
		<Pressable
			key={hex}
			accessibilityLabel={label}
			style={[
				styles.swatch,
				{ backgroundColor: hex === 'auto' ? '#8ea1c9' : hex },
				chosen === hex ? styles.swatchOn : null,
			]}
			onPress={() => {
				record('log', `tapped glass colour: ${label}`)
				onPick(hex)
			}}
		/>
	)

	const rainbow = (
		<Pressable
			key="wheel"
			accessibilityLabel="Colour wheel"
			style={[styles.swatch, styles.rainbow, wheel ? styles.swatchOn : null]}
			onPress={() => {
				record('log', `tapped the colour wheel: ${wheel ? 'closing' : 'opening'}`)
				setWheel(!wheel)
			}}
		>
			{RAINBOW.map(colour => (
				<View key={colour} style={[styles.rainbowBand, { backgroundColor: colour }]} />
			))}
		</Pressable>
	)

	return (
		<View style={styles.pillWrap}>
			<Text variant="text-sm/semibold" color="text-default">
				{label}
			</Text>
			<Text variant="text-xs/medium" color="text-muted">
				{chosen
					? `Using ${chosen}. Tap a swatch, open the wheel, or type a colour.`
					: 'Following the colour preset. Tap a swatch or open the wheel.'}
			</Text>
			<View style={styles.swatchRow}>
				{first ? swatch(first[0], first[1]) : null}
				{rainbow}
				{rest.map(([hex, label]) => swatch(hex, label))}
			</View>
			{wheel ? (
				<ColourWheel
					value={chosen}
					onPick={colour => {
						record('log', `the wheel picked ${colour}`)
						onPick(colour)
					}}
				/>
			) : null}
			<View style={styles.urlRow}>
				<TextInput
					style={styles.input}
					placeholder="Type a colour, like #7aa2ff"
					placeholderTextColor="rgba(255, 255, 255, 0.45)"
					value={typed}
					onChangeText={setTyped}
					autoCapitalize="none"
					autoCorrect={false}
				/>
				<Pressable
					style={styles.button}
					onPress={() => {
						const hex = normaliseHex(typed)
						record('log', `typed a glass colour: ${typed}`)
						if (!hex) {
							record('warn', `not a hex colour: ${typed}`)
							setTyped('')
							return
						}
						onPick(hex)
						setTyped('')
					}}
				>
					<Text variant="text-sm/semibold" color="text-default">
						Set
					</Text>
				</Pressable>
			</View>
			<View style={styles.buttonRow}>
				<Pressable
					style={styles.button}
					onPress={() => {
						record('log', 'glass colour back to the preset')
						onPick('auto')
					}}
				>
					<Text variant="text-sm/medium" color="text-muted">
						Follow preset
					</Text>
				</Pressable>
			</View>
		</View>
	)
}

/**
 * The round wheel: the angle is the hue, the rings run from the palest shade
 * outside to the deepest in the middle, and the middle shows the colour in use.
 * Every cell is a plain Pressable, so any shade is one tap away.
 */
function ColourWheel({
	value,
	onPick,
}: {
	value: string
	onPick: (colour: string) => void
}) {
	const radius = WHEEL_SIZE / 2
	const ringWidth = radius / WHEEL_RINGS
	const middle = 20
	const cells: ReactElement[] = []

	for (let ring = 0; ring < WHEEL_RINGS; ring += 1) {
		const depth = WHEEL_RINGS > 1 ? ring / (WHEEL_RINGS - 1) : 0
		const lightness = 0.86 - depth * 0.4
		const saturation = 0.74 + depth * 0.26
		const mid = radius - ringWidth * (ring + 0.5)
		const height = Math.round((2 * Math.PI * mid) / WHEEL_SECTORS) + 2
		const width = Math.round(ringWidth) + 2

		for (let sector = 0; sector < WHEEL_SECTORS; sector += 1) {
			const hue = (sector / WHEEL_SECTORS) * 360
			const colour = hslToHex(hue, saturation, lightness)
			const angle = (hue * Math.PI) / 180
			cells.push(
				<Pressable
					key={`${ring}-${sector}`}
					accessibilityLabel={`Colour ${colour}`}
					style={{
						position: 'absolute',
						left: radius + Math.cos(angle) * mid - width / 2,
						top: radius + Math.sin(angle) * mid - height / 2,
						width,
						height,
						borderRadius: 2,
						backgroundColor: colour,
						transform: [{ rotate: `${hue + 90}deg` }],
					}}
					onPress={() => onPick(colour)}
				/>,
			)
		}
	}

	return (
		<View style={styles.wheelWrap}>
			<View style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}>
				{cells}
				<View
					pointerEvents="none"
					style={[
						styles.wheelMiddle,
						{
							left: radius - middle / 2,
							top: radius - middle / 2,
							width: middle,
							height: middle,
							borderRadius: middle / 2,
							backgroundColor: value || '#8ea1c9',
						},
					]}
				/>
			</View>
			<Text variant="text-xs/medium" color="text-muted">
				Tap a shade: the angle is the hue, the rings run from the palest outside
				to the deepest in the middle.
			</Text>
		</View>
	)
}

/**
 * The two photo rows. The preview one is drawn inside the preview block only,
 * the chat one is painted behind the chat by the plugin itself.
 */
function PhotoCard({
	settings,
	set,
}: {
	settings: Settings
	set: (patch: Partial<Settings>) => void
}) {
	const [note, setNote] = useState('')

	const setLink = (key: 'previewImage' | 'chatImage', link: string) => {
		const trimmed = link.trim()
		record('log', `tapped Set link for ${key}`)
		if (!trimmed) {
			record('warn', `${key} link was empty`)
			setNote('Paste an image link first.')
			return
		}
		record('log', `${key} link set to ${trimmed.slice(0, 60)}`)
		setNote('')
		set({ [key]: trimmed } as Partial<Settings>)
	}

	return (
		<View style={styles.card}>
			<Text variant="text-md/semibold" color="text-default">
				Photos
			</Text>
			<PhotoRow
				title="Preview background"
				detail="Drawn inside the preview only, nowhere else in the app."
				value={settings.previewImage}
				onClear={() => {
					record('log', 'cleared the preview background')
					set({ previewImage: '' })
				}}
				onSetLink={link => setLink('previewImage', link)}
			/>
			<PhotoRow
				title="Chat background"
				detail="Painted behind the chat itself, and it shows in the preview."
				value={settings.chatImage}
				onClear={() => {
					record('log', 'cleared the chat background')
					set({ chatImage: '' })
				}}
				onSetLink={link => setLink('chatImage', link)}
			/>
			{note ? (
				<Text variant="text-sm/medium" color="text-muted">
					{note}
				</Text>
			) : null}
		</View>
	)
}

function PhotoRow({
	title,
	detail,
	value,
	onClear,
	onSetLink,
}: {
	title: string
	detail: string
	value: string
	onClear: () => void
	onSetLink: (link: string) => void
}) {
	const [link, setLink] = useState('')

	return (
		<View style={styles.photoBlock}>
			<Text variant="text-sm/semibold" color="text-default">
				{title}
			</Text>
			<Text variant="text-xs/medium" color="text-muted">
				{value ? detail : `${detail} Nothing chosen yet.`}
			</Text>
			<View style={styles.urlRow}>
				<TextInput
					style={styles.input}
					placeholder="Paste an image link"
					placeholderTextColor="rgba(255, 255, 255, 0.45)"
					value={link}
					onChangeText={setLink}
					autoCapitalize="none"
					autoCorrect={false}
					keyboardType="url"
				/>
				<Pressable style={styles.button} onPress={() => onSetLink(link)}>
					<Text variant="text-sm/semibold" color="text-default">
						Set
					</Text>
				</Pressable>
				{value ? (
					<Pressable style={styles.button} onPress={onClear}>
						<Text variant="text-sm/medium" color="text-muted">
							Clear
						</Text>
					</Pressable>
				) : null}
			</View>
			{value ? (
				<Text variant="text-xs/medium" color="text-muted">
					Using {value.length > 60 ? `${value.slice(0, 60)}...` : value}
				</Text>
			) : null}
		</View>
	)
}

/**
 * Asks Discord to reload itself, which is the reliable way to pick up a change
 * that only shows after the app restarts. Every shape is tried and every
 * failure is shown, so the button never looks dead.
 */
function ReloadCard() {
	const [note, setNote] = useState('')

	return (
		<View style={styles.card}>
			<Text variant="text-md/semibold" color="text-default">
				Reload Discord
			</Text>
			<Text variant="text-xs/medium" color="text-muted">
				Use this after changing a setting that needs a restart, or after turning
				the plugin on.
			</Text>
			<View style={styles.buttonRow}>
				<Pressable
					style={styles.button}
					onPress={() => {
						record('log', 'tapped Reload Discord')
						const problem = reloadDiscord()
						setNote(problem ? problem : 'Asked Discord to reload.')
					}}
				>
					<Text variant="text-sm/semibold" color="text-default">
						Reload now
					</Text>
				</Pressable>
			</View>
			{note ? (
				<Text variant="text-xs/medium" color="text-muted">
					{note}
				</Text>
			) : null}
		</View>
	)
}

/** Reloads the app. Returns null when the request went out, or why it did not. */
function reloadDiscord(): string | null {
	try {
		const native = (valenced as any)?.discord?.native
		const updater =
			native?.BundleUpdaterManager ??
			native?.nativeModules?.BundleUpdaterManager ??
			native?.default?.BundleUpdaterManager
		if (typeof updater?.reload === 'function') {
			updater.reload()
			return null
		}
		record('warn', 'no reload the plugin can reach')
		return 'This build has no reload the plugin can reach. Close Discord from the recents list and open it again.'
	} catch (error) {
		record('warn', `reload failed: ${String(error)}`)
		return `Reload failed: ${String(error)}`
	}
}

/** The recent log lines, with a one-tap copy so nothing has to be screenshotted. */
function LogCard() {
	const [note, setNote] = useState('')
	const recent = logLines()

	return (
		<View style={styles.card}>
			<Text variant="text-md/semibold" color="text-default">
				Log
			</Text>
			<Text variant="text-xs/medium" color="text-muted">
				Liquid Chat keeps the last {recent.length} lines it logged in memory.
			</Text>
			<View style={styles.buttonRow}>
				<Pressable
					style={styles.button}
					onPress={() => {
						const problem = copyLog()
						setNote(problem ? problem : 'Copied to the clipboard.')
					}}
				>
					<Text variant="text-sm/semibold" color="text-default">
						Copy log
					</Text>
				</Pressable>
			</View>
			{note ? (
				<Text variant="text-xs/medium" color="text-muted">
					{note}
				</Text>
			) : null}
			{recent.slice(-6).map((line, index) => (
				<Text key={index} variant="text-xs/medium" color="text-muted">
					{line}
				</Text>
			))}
		</View>
	)
}

function labelFor(settings: Settings) {
	const preset = presetFor(settings.strength)
	const name =
		STRENGTH_PRESETS.find(entry => entry.value === preset)?.label ?? 'Custom'
	const colour =
		COLOURS.find(([value]) => value === settings.colour)?.[1] ?? 'White'
	return `${name} ${settings.strength} · ${colour}`
}

/**
 * One preview under the strength slider and another under the fine tuning
 * sliders, so a preview is always in view while a control is being dragged.
 */
function Preview({ settings, reply }: { settings: Settings; reply?: boolean }) {
	return (
		<View style={styles.preview}>
			<Text variant="text-md/semibold" color="text-default">
				Preview
			</Text>
			{reply ? (
				<Sample settings={settings} label={`${labelFor(settings)} · replying`} reply />
			) : (
				<>
					<Sample settings={{ ...settings, enabled: false }} label="No glass" />
					<Sample settings={settings} label={labelFor(settings)} />
				</>
			)}
		</View>
	)
}

/**
 * One message bar drawn with the same glass styles and the same layer order the
 * plugin puts on the real bar, at the same height, over a dark chat.
 */
function Sample({
	settings,
	label,
	reply,
}: {
	settings: Settings
	label: string
	reply?: boolean
}) {
	const glass = buildGlass(settings)
	// The chat background shows here too, so the preview reads like the real bar.
	const background = settings.previewImage || settings.chatImage

	return (
		<View style={styles.sampleWrap}>
			<Text variant="text-xs/medium" color="text-muted">
				{label}
			</Text>
			<View style={styles.sample}>
				{background ? (
					<Image
						source={{ uri: background }}
						style={styles.sampleImage as any}
						resizeMode="cover"
					/>
				) : null}
				<View style={styles.chat}>
					<View style={styles.chatRow}>
						<View style={styles.avatar} />
						<View style={[styles.line, styles.lineWide]} />
					</View>
					<View style={styles.chatRow}>
						<View style={styles.avatar} />
						<View style={[styles.line, styles.lineMid]} />
					</View>
					<View style={styles.chatRow}>
						<View style={styles.avatar} />
						<View style={[styles.line, styles.lineNarrow]} />
					</View>
				</View>
				<View style={styles.sampleBar}>
					{reply ? (
						<View
							style={[
								styles.replySample,
								settings.enabled ? replyBannerStyle(settings) : styles.plainBox,
							]}
						>
							<Text variant="text-xs/medium" color="text-muted">
								Replying to Muhammad.
							</Text>
							<View style={styles.spacer} />
							<Text variant="text-xs/medium" color="text-muted">
								@ ON
							</Text>
						</View>
					) : null}
					<View
						style={[
							styles.sampleBox,
							settings.enabled ? glass.box : styles.plainBox,
						]}
					>
						{settings.enabled ? (
							<View pointerEvents="none" style={glass.frost} />
						) : null}
						<View style={styles.sampleRow}>
							<View style={styles.plus} />
							<Text variant="text-md/medium" color="text-muted">
								Message #chat
							</Text>
							<View style={styles.spacer} />
							<View style={styles.icon} />
							<View style={styles.icon} />
							<View style={styles.icon} />
						</View>
						{settings.enabled ? (
							<View pointerEvents="none" style={glass.veil} />
						) : null}
						{settings.enabled ? (
							<View pointerEvents="none" style={glass.glow} />
						) : null}
						{settings.enabled ? (
							<View pointerEvents="none" style={glass.lip} />
						) : null}
					</View>
				</View>
			</View>
		</View>
	)
}

/**
 * Discord's slider has shipped under two prop spellings (minimumValue/onValueChange
 * and minValue/onChange), so it gets both and reads whichever it wants.
 */
function sliderProps(
	label: string,
	value: number,
	max: number,
	onChange: (value: number) => void,
) {
	const update = (next: number) => onChange(clamp(next, 0, max))

	return {
		value,
		step: 1,
		minimumValue: 0,
		maximumValue: max,
		minValue: 0,
		maxValue: max,
		onValueChange: update,
		onChange: update,
		accessibilityLabel: label,
	}
}

function SliderRow({
	label,
	value,
	max,
	onChange,
}: {
	label: string
	value: number
	max: number
	onChange: (value: number) => void
}) {
	return (
		<View style={styles.sliderRow}>
			<View style={styles.sliderHeader}>
				<Text variant="text-sm/semibold" color="text-default">
					{label}
				</Text>
				<Text variant="text-sm/medium" color="text-muted">
					{String(clamp(value, 0, max))}
				</Text>
			</View>
			<Slider {...(sliderProps(label, value, max, onChange) as any)} />
		</View>
	)
}

const styles: Record<string, any> = {
	page: { gap: 24 },
	note: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 16,
		gap: 6,
	},
	preview: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 12,
		gap: 10,
	},
	card: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 16,
		gap: 14,
	},
	sampleWrap: { gap: 6 },
	// Stays inside the sample box, which clips it.
	sampleImage: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
	},
	photoBlock: { gap: 8 },
	pillWrap: { gap: 8 },
	swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	rainbow: { overflow: 'hidden', padding: 0, flexDirection: 'row' },
	rainbowBand: { flex: 1, height: '100%' },
	wheelWrap: { gap: 8, alignItems: 'center' },
	grid: { gap: 4 },
	gridRow: { flexDirection: 'row', gap: 4 },
	cell: {
		flex: 1,
		aspectRatio: 1,
		borderRadius: 4,
		borderWidth: 1,
		borderColor: 'rgba(255, 255, 255, 0.10)',
	},
	cellOn: { borderWidth: 2, borderColor: '#ffffff' },
	swatch: {
		width: 32,
		height: 32,
		borderRadius: 16,
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.12)',
	},
	wheelMiddle: {
		position: 'absolute',
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.85)',
	},
	swatchOn: { borderColor: 'rgba(255, 255, 255, 0.95)' },
	buttonOn: { backgroundColor: 'rgba(255, 255, 255, 0.30)' },
	urlRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	input: {
		flex: 1,
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderRadius: 10,
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		color: '#ffffff',
	},
	buttonRow: { flexDirection: 'row', gap: 8 },
	button: {
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 10,
		backgroundColor: 'rgba(255, 255, 255, 0.10)',
	},
	// A dark chat behind the bar, so the glass reads the way it does in the app.
	sample: {
		borderRadius: 12,
		overflow: 'hidden',
		backgroundColor: '#0c0f16',
	},
	chat: {
		paddingHorizontal: 12,
		paddingTop: 12,
		paddingBottom: 26,
		gap: 9,
	},
	chatRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	avatar: {
		width: 14,
		height: 14,
		borderRadius: 7,
		backgroundColor: 'rgba(255, 255, 255, 0.16)',
	},
	line: {
		height: 8,
		borderRadius: 4,
		backgroundColor: 'rgba(255, 255, 255, 0.22)',
	},
	lineWide: { width: '70%' },
	lineNarrow: { width: '40%' },
	lineMid: { width: '55%' },
	sampleBar: {
		paddingHorizontal: 8,
		paddingBottom: 8,
	},
	// Short and compact, the size the real bar is pulled to.
	sampleBox: {
		justifyContent: 'center',
		paddingHorizontal: 14,
		paddingVertical: 8,
	},
	// The reply banner drawn above the bar, the way Discord stacks them.
	replySample: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingVertical: 10,
	},
	// What the bar looks like with the plugin off: Discord's own input colour.
	plainBox: {
		backgroundColor: '#1c2333',
		borderRadius: 20,
	},
	sampleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	spacer: { flex: 1 },
	plus: {
		width: 16,
		height: 16,
		borderRadius: 8,
		backgroundColor: 'rgba(255, 255, 255, 0.35)',
	},
	icon: {
		width: 14,
		height: 14,
		borderRadius: 7,
		backgroundColor: 'rgba(255, 255, 255, 0.25)',
	},
	sliderRow: { gap: 4 },
	sliderHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
}
