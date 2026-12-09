import { useState } from 'react'
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native'
import {
	COLOURS,
	DefaultSettings,
	STRENGTH_PRESETS,
	TINT_CHOICES,
	buildGlass,
	clamp,
	hslToHex,
	levelFor,
	normaliseHex,
	presetFor,
} from './glass'
import { copyLog, logLines, record } from './log'
import { lookupModule } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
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

/**
 * Valenced has no image-picker API of its own, so Discord's own picker module
 * is looked up the same way the message bar is. Both the lookup and the
 * callback are guarded: a settings row that throws takes the plugin row down.
 */
const PICKER_CALLS = [
	'launchImageLibrary',
	'launchImageLibraryAsync',
	'openImageLibrary',
	'openImagePicker',
	'showImagePicker',
	'pickImage',
]

/** The picker function these exports offer, on the module or its default. */
function pickerCall(exports: any): { owner: any; name: string } | null {
	if (!exports) return null
	for (const owner of [exports, exports?.default]) {
		if (!owner || typeof owner !== 'object') continue
		for (const name of PICKER_CALLS) {
			if (typeof owner[name] === 'function') return { owner, name }
		}
	}
	return null
}

const withImagePicker = createFilterGenerator(
	(_args, _id, exports: any) => pickerCall(exports) !== null,
	() => 'com.z3em99.liquid-chat.imagePicker',
	FilterScopes.Initialized,
)

/**
 * Discord's own picker is a plain object with the library, the camera and the
 * cropper on it. Looking for that exact shape first matters: the bundle also
 * contains the bare native module, which exposes `launchImageLibrary` too and
 * accepts the call without ever opening anything.
 */
const withDiscordPicker = createFilterGenerator(
	(_args, _id, exports: any) => {
		const picker = exports?.default
		return (
			!!picker &&
			typeof picker.launchImageLibrary === 'function' &&
			typeof picker.launchCropper === 'function'
		)
	},
	() => 'com.z3em99.liquid-chat.discordPicker',
	FilterScopes.Initialized,
)

/** A short, safe preview of whatever the picker answered with. */
function describe(value: any): string {
	try {
		if (value == null) return 'nothing came back'
		const text = JSON.stringify(value)
		return text.length > 120 ? `${text.slice(0, 120)}...` : text
	} catch {
		return String(value)
	}
}

/** The picked file as a uri, whatever shape the picker answers in. */
function firstUri(result: any): string | null {
	if (!result) return null
	if (typeof result === 'string') return result
	if (typeof result.uri === 'string') return result.uri
	if (typeof result.path === 'string') return result.path
	for (const list of [result.assets, result.files, result.selected, result.media]) {
		if (Array.isArray(list) && list.length > 0) {
			const uri = firstUri(list[0])
			if (uri) return uri
		}
	}
	if (Array.isArray(result) && result.length > 0) return firstUri(result[0])
	return null
}

/**
 * Opens the phone's photo picker. Returns null when the call went out, or a
 * short reason when this build of Discord has no picker the plugin can reach.
 * `onEvent` reports every step, so a tap that goes nowhere says so on screen.
 */
function pickImage(
	onPicked: (uri: string) => void,
	onEvent: (line: string) => void,
): string | null {
	try {
		let call: { owner: any; name: string } | null = null
		let moduleId = ''

		for (const filter of [withDiscordPicker(), withImagePicker()]) {
			const found: any = lookupModule(filter as any)
			const candidate = pickerCall(found?.[0])
			if (!candidate) continue
			call = candidate
			moduleId = String(found?.[1] ?? '')
			break
		}

		if (!call) {
			return 'This build of Discord has no photo picker the plugin can reach.'
		}

		let answered = false
		const finish = (result: any) => {
			if (answered) return
			answered = true
			const uri = firstUri(result)
			if (uri) {
				record('log', 'the picker returned a photo')
				onEvent('The picker returned a photo. It is set below.')
				onPicked(uri)
				return
			}
			record('warn', `the picker answered without a photo: ${describe(result)}`)
			onEvent(`The picker closed without a photo (${describe(result)}).`)
		}

		record('log', `calling ${call.name} on module ${moduleId}`)
		onEvent(
			`Called ${call.name} on module ${moduleId || 'unknown'}. If nothing opens, send this line to me.`,
		)
		const returned = call.owner[call.name]({ mediaType: 'photo' }, finish)
		if (returned && typeof returned.then === 'function') {
			returned.then(finish).catch((error: unknown) => {
				record('warn', `the picker failed: ${String(error)}`)
				onEvent(`The picker failed: ${String(error)}`)
			})
		}
		return null
	} catch (error) {
		record('warn', `the picker threw: ${String(error)}`)
		return String(error)
	}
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
							paints a milky frost under the bar instead. It runs from 0 to 100,
							and the top of the range hides the chat almost completely.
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
const SWATCHES = TINT_CHOICES

const WHEEL_RINGS = 5
const WHEEL_SECTORS = 16
const WHEEL_SIZE = 208

/**
 * The glass tint: the quick swatches, a rainbow circle that opens a wheel, and
 * a hex field. Everything is a plain Pressable, so a tap always lands.
 */
function ColourPicker({
	value,
	onPick,
}: {
	value: string
	onPick: (value: string) => void
}) {
	const [typed, setTyped] = useState('')
	const [wheel, setWheel] = useState(false)
	const chosen = value && value !== 'auto' ? value.toLowerCase() : ''

	return (
		<View style={styles.pillWrap}>
			<Text variant="text-sm/semibold" color="text-default">
				Glass colour
			</Text>
			<Text variant="text-xs/medium" color="text-muted">
				{chosen
					? `Using ${chosen}. Tap a swatch, open the wheel, or type a colour.`
					: 'Following the colour preset. Tap a swatch or open the wheel.'}
			</Text>
			<View style={styles.swatchRow}>
				{SWATCHES.map(([hex, label]) => (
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
				))}
				<Pressable
					accessibilityLabel="Colour wheel"
					style={[styles.swatch, styles.rainbow, wheel ? styles.swatchOn : null]}
					onPress={() => {
						record('log', `tapped the colour wheel: ${wheel ? 'closing' : 'opening'}`)
						setWheel(!wheel)
					}}
				>
					{RAINBOW.map(colour => (
						<View
							key={colour}
							style={[styles.rainbowBand, { backgroundColor: colour }]}
						/>
					))}
				</Pressable>
			</View>
			{wheel ? (
				<ColourWheel
					onPick={colour => {
						record('log', `the wheel picked ${colour}`)
						onPick(colour)
					}}
				/>
			) : null}
			<View style={styles.urlRow}>
				<TextInput
					style={styles.input}
					placeholder="Or type a colour, like #7aa2ff"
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

const RAINBOW = ['#ff3b30', '#ffcc00', '#34c759', '#32ade6', '#5856d6', '#ff2d95']

/**
 * A round wheel of tappable dots: the angle picks the hue, the distance from
 * the middle picks how strong the colour is. Drawn from plain views, so every
 * dot responds to a tap.
 */
function ColourWheel({ onPick }: { onPick: (colour: string) => void }) {
	const radius = WHEEL_SIZE / 2
	const dots: ReactElement[] = []

	for (let ring = 0; ring < WHEEL_RINGS; ring += 1) {
		const mid = radius * (1 - (ring + 0.5) / WHEEL_RINGS)
		const size = Math.max(16, Math.round((radius / WHEEL_RINGS) * 1.2))
		const saturation = Math.max(0.25, 1 - ring * 0.18)

		for (let sector = 0; sector < WHEEL_SECTORS; sector += 1) {
			const angle = (sector / WHEEL_SECTORS) * Math.PI * 2
			const colour = hslToHex(
				Math.round((sector / WHEEL_SECTORS) * 360),
				saturation,
				0.55,
			)
			dots.push(
				<Pressable
					key={`${ring}-${sector}`}
					accessibilityLabel={`Colour ${colour}`}
					style={{
						position: 'absolute',
						left: radius + Math.cos(angle) * mid - size / 2,
						top: radius + Math.sin(angle) * mid - size / 2,
						width: size,
						height: size,
						borderRadius: size / 2,
						backgroundColor: colour,
					}}
					onPress={() => onPick(colour)}
				/>,
			)
		}
	}

	return (
		<View style={styles.wheelWrap}>
			<View style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}>{dots}</View>
			<Text variant="text-xs/medium" color="text-muted">
				Tap a dot: the angle is the hue, how far out it sits is how strong it
				reads.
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

	const choose = (key: 'previewImage' | 'chatImage') => {
		record('log', `tapped Choose for ${key}`)
		setNote('Looking for the phone photo picker...')
		const problem = pickImage(
			uri => {
				record('log', `${key} set from the picker`)
				setNote('')
				set({ [key]: uri } as Partial<Settings>)
			},
			line => setNote(line),
		)
		if (problem) {
			record('warn', `${key} picker failed: ${problem}`)
			setNote(`${problem} Paste a link below instead.`)
		}
	}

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
				onChoose={() => choose('previewImage')}
				onClear={() => {
					record('log', 'cleared the preview background')
					set({ previewImage: '' })
				}}
				onSetLink={link => setLink('previewImage', link)}
			/>
			<PhotoRow
				title="Chat background"
				detail="Painted behind the chat itself, and it stays while the keyboard is open."
				value={settings.chatImage}
				onChoose={() => choose('chatImage')}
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
	onChoose,
	onClear,
	onSetLink,
}: {
	title: string
	detail: string
	value: string
	onChoose: () => void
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
			<View style={styles.buttonRow}>
				<Pressable style={styles.button} onPress={onChoose}>
					<Text variant="text-sm/semibold" color="text-default">
						Choose from phone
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
			<View style={styles.urlRow}>
				<TextInput
					style={styles.input}
					placeholder="Or paste an image link"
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
function Preview({ settings }: { settings: Settings }) {
	return (
		<View style={styles.preview}>
			<Text variant="text-md/semibold" color="text-default">
				Preview
			</Text>
			<Sample settings={{ ...settings, enabled: false }} label="No glass" />
			<Sample settings={settings} label={labelFor(settings)} />
		</View>
	)
}

/**
 * One message bar drawn with the same glass styles and the same layer order the
 * plugin puts on the real bar, at the same height, over a dark chat.
 */
function Sample({ settings, label }: { settings: Settings; label: string }) {
	const glass = buildGlass(settings)

	return (
		<View style={styles.sampleWrap}>
			<Text variant="text-xs/medium" color="text-muted">
				{label}
			</Text>
			<View style={styles.sample}>
				{settings.previewImage ? (
					<Image
						source={{ uri: settings.previewImage }}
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
	swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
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
		width: 34,
		height: 34,
		borderRadius: 17,
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.12)',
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
