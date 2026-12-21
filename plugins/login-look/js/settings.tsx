import { LOGIN_LINES, REGISTER_LINES } from './store'
import { Design } from '@valenced/discord/design'
import { reloadApp } from '@valenced/modules/native/app'
import { React, ReactNative } from '@valenced/react'
import { copyLog, log } from './log'
import { MARK } from './assets'
import { ColourButton } from './colourpicker'
import { availableShapes, cutFor, shapeCorners, svgParts } from './shapes'
import { placeAt } from './layout'
import { LookScreen } from './screen'
import { DefaultLayout, addWidget, isTextKind, isWidget, pieces, readSettings, removePiece } from './store'
import { THEMES, themeById } from './themes'
import type { Item, Kind, Piece, Settings } from './store'

/**
 * The settings, in the shape of One UI, built around a preview.
 *
 * The preview is the plugin's own sign-in screen, drawn by the same code the
 * real one uses, so what is seen here is what the phone will show. Everything
 * is done here first; putting it on the real sign-in screen is a separate act.
 */

const { ScrollView, View, Text, Pressable, TextInput, Image, useWindowDimensions } = ReactNative as any

/**
 * The design system is read when a control is drawn, not when this module is
 * evaluated. Transparent Chat and chat-text-color both do it this way, and
 * liquid-chat carries the reason: Valenced evaluates a plugin at the preInit
 * stage, where the design system is not up yet and reading it throws.
 */
const Slider = (props: any) => {
	const Real = (Design as any)?.Slider
	return Real ? <Real {...props} /> : null
}

const C = {
	bg: '#000000',
	card: '#1c1c1e',
	card2: '#2a2a2d',
	text: '#ffffff',
	muted: '#8b8b92',
	accent: '#3E7BFA',
	line: 'rgba(255,255,255,0.06)',
}

const S = {
	page: { flex: 1, minHeight: 0, backgroundColor: C.bg, overflow: 'hidden', userSelect: 'none' },
	body: { paddingHorizontal: 16, paddingBottom: 40 },
	sect: { color: C.muted, fontSize: 12.5, fontWeight: '600', marginTop: 16, marginBottom: 7, marginLeft: 12 },
	card: { backgroundColor: C.card, borderRadius: 26, paddingVertical: 4, marginBottom: 4, overflow: 'hidden' },
	cardPad: { backgroundColor: C.card, borderRadius: 26, padding: 16, marginBottom: 4 },
	row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, minHeight: 56 },
	rowLine: { borderTopWidth: 1, borderTopColor: C.line },
	rowTitle: { color: C.text, fontSize: 15.5, fontWeight: '500' },
	rowSub: { color: C.muted, fontSize: 12.5, marginTop: 3, lineHeight: 17 },
	value: { color: '#9a9aa1', fontSize: 14.5 },
	chev: { color: '#6f6f76', fontSize: 18, marginLeft: 6 },
	header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
	back: { color: C.text, fontSize: 22, marginRight: 10 },
	title: { color: C.text, fontSize: 24, fontWeight: '700', flex: 1 },
	action: { color: C.accent, fontSize: 15, fontWeight: '600' },
	chipRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 },
	chip: { height: 34, paddingHorizontal: 15, borderRadius: 17, backgroundColor: C.card2, marginRight: 8, marginBottom: 8, justifyContent: 'center' },
	chipOn: { backgroundColor: C.accent },
	chipText: { color: '#d6d6db', fontSize: 13.5, fontWeight: '500' },
	chipTextOn: { color: '#ffffff' },
	field: { backgroundColor: C.card2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: C.text, fontSize: 15.5 },
	label: { color: C.muted, fontSize: 12.5, marginBottom: 7 },
	button: { height: 48, borderRadius: 16, backgroundColor: C.card2, alignItems: 'center', justifyContent: 'center', flex: 1 },
	buttonOn: { backgroundColor: C.accent },
	buttonText: { color: C.text, fontSize: 15, fontWeight: '600' },
	buttonRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12 },
	sliderWrap: { paddingHorizontal: 18, paddingBottom: 8 },
	sliderLabel: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 0 },
	tabBar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#0b0b0d' },
	tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
	tabText: { color: C.muted, fontSize: 12, fontWeight: '600' },
	tabTextOn: { color: C.accent },
}

function Header({ title, onBack, action, onAction }: any) {
	return (
		<View style={S.header}>
			{onBack ? (
				<Pressable onPress={onBack} hitSlop={12}>
					<Text style={S.back}>‹</Text>
				</Pressable>
			) : null}
			<Text style={S.title}>{title}</Text>
			{action ? (
				<Pressable onPress={onAction} hitSlop={12}>
					<Text style={S.action}>{action}</Text>
				</Pressable>
			) : null}
		</View>
	)
}

function Row({ title, sub, value, onPress, last }: any) {
	return (
		<Pressable onPress={onPress} style={[S.row, !last && S.rowLine]}>
			<View style={{ flex: 1 }}>
				<Text style={S.rowTitle}>{title}</Text>
				{sub ? <Text style={S.rowSub}>{sub}</Text> : null}
			</View>
			{value ? <Text style={S.value}>{value}</Text> : null}
			{onPress ? <Text style={S.chev}>›</Text> : null}
		</Pressable>
	)
}

/**
 * Discord's slider has shipped under two prop spellings, so it is given both
 * and reads whichever it wants. Transparent Chat does the same, and its
 * sliders are the ones confirmed working on his phone.
 *
 * Every change is written to the log: what the control emitted, and the value
 * the preview then read back, so a dead slider says where it died.
 */
function readPath(source: any, path?: string): any {
	if (!path || !source) return undefined
	return path.split('.').reduce((at: any, key: string) => (at == null ? at : at[key]), source)
}

function SliderRow({ label, value, min = 0, max = 100, step = 1, onChange, read }: any) {
	const update = (next: any) => {
		const number = Number(next)
		const fixed = Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : value
		const seen = onChange(fixed)
		log(`slider ${label}: control gave ${fixed}, preview read ${String(seen === undefined ? readPath(lastSettings.current, read) : seen)}`)
	}
	return (
		<View style={S.sliderWrap}>
			<View style={S.sliderLabel}>
				<Text style={S.rowTitle}>{label}</Text>
				<Text style={S.value}>{Math.round(value)}</Text>
			</View>
			<Slider
				value={value}
				step={step}
				minimumValue={min}
				maximumValue={max}
				minValue={min}
				maxValue={max}
				onValueChange={update}
				onChange={update}
				accessibilityLabel={label}
			/>
		</View>
	)
}

/** The settings the last write produced, so a slider can say what the preview saw. */
const lastSettings: { current: any } = { current: null }

/** A photo set by link, the way Transparent Chat takes its background: a link
 *  field with a Set button. No picker exists in this build, so a link is how a
 *  photo gets in; the gallery route was dropped at his word. */
function PhotoLink({ value, onSet, onClear }: any) {
	const [link, setLink] = React.useState('')
	return (
		<View style={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 4 }}>
			<Text style={S.label}>Image link</Text>
			<View style={{ flexDirection: 'row', gap: 8 }}>
				<TextInput
					style={[S.field, { flex: 1 }]}
					placeholder="Paste an image link"
					placeholderTextColor="#6f6f76"
					value={link}
					onChangeText={setLink}
					autoCapitalize="none"
					autoCorrect={false}
					keyboardType="url"
				/>
				<Pressable
					style={{ backgroundColor: C.accent, borderRadius: 14, paddingHorizontal: 20, justifyContent: 'center', height: 46 }}
					onPress={() => onSet(link.trim())}
				>
					<Text style={{ color: '#ffffff', fontSize: 15, fontWeight: '600' }}>Set</Text>
				</Pressable>
			</View>
			{value ? (
				<Text style={[S.label, { marginTop: 8 }]}>Using {value.length > 60 ? `${value.slice(0, 60)}...` : value}</Text>
			) : null}
			{value ? (
				<Pressable onPress={onClear} hitSlop={10}>
					<Text style={[S.action, { paddingTop: 10 }]}>Clear the photo</Text>
				</Pressable>
			) : null}
		</View>
	)
}

function Chip({ label, on, onPress }: any) {
	return (
		<Pressable onPress={onPress} style={[S.chip, on && S.chipOn]}>
			<Text style={[S.chipText, on && S.chipTextOn]}>{label}</Text>
		</Pressable>
	)
}


/** The swatch row every colour in the plugin uses: a set of colours and a way
 *  back to none. */
function Swatches({ colours, value, onPick, label }: any) {
	return (
		<View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: 2 }}>
			{colours.map((colour: string) => (
				<Pressable
					key={colour || 'none'}
					accessibilityLabel={`${label} ${colour || 'none'}`}
					onPress={() => onPick(colour)}
					style={{
						width: 28,
						height: 28,
						borderRadius: 14,
						marginRight: 8,
						marginBottom: 8,
						backgroundColor: colour || 'rgba(255,255,255,0.10)',
						borderWidth: 2,
						borderColor: value === colour ? C.accent : 'rgba(255,255,255,0.18)',
						alignItems: 'center',
						justifyContent: 'center',
					}}
				>
					{colour ? null : <Text style={{ color: C.muted, fontSize: 9 }}>none</Text>}
				</Pressable>
			))}
		</View>
	)
}

const TEXT_COLOURS = ['', '#ffffff', '#e3c894', '#c6ccd8', '#00a8fc', '#ff6b6b', '#000000']
const FILL_COLOURS = ['', '#ffffff', '#1e1f22', '#3E7BFA', '#e3c894', '#000000']
const FRAME_COLOURS = ['', '#e3c894', '#ffffff', '#8b8b92', '#3E7BFA']

/**
 * One of Discord's own screens, as he wants it: the backdrop behind it, its own
 * theme, and every line on it - his words, his colour, his size, his fade, his
 * offset. A button line also gets its fill, corners and height.
 *
 * Nothing here rebuilds the form: each entry is applied to Discord's own element
 * when the screen draws, so the fields, the buttons and the passkey row keep
 * working exactly as Discord made them.
 */
function ScreenPanel({ which, look, dress }: any) {
	const lines: string[] = which === 'register' ? REGISTER_LINES : LOGIN_LINES
	const [line, setLine] = React.useState(lines[0])
	const entry: any = look.words?.[line] ?? {}
	const button: any = look.buttons?.[line] ?? {}
	const isButton = /^(Log In|Next|Register)$/.test(line)
	const put = (patch: any) => dress({ words: { ...(look.words ?? {}), [line]: { ...entry, ...patch } } })
	const shape = (patch: any) => dress({ buttons: { ...(look.buttons ?? {}), [line]: { ...button, ...patch } } })
	return (
		<View style={{ paddingHorizontal: 16, paddingTop: 6 }}>
			<Text style={S.label}>{which === 'register' ? 'Register screen' : 'Log In screen'}</Text>

			<Text style={[S.label, { marginTop: 6 }]}>Picture</Text>
			<TextInput
				style={S.field}
				value={look.photo}
				placeholder="Paste a picture link for this screen"
				placeholderTextColor="#6f6f76"
				onChangeText={(photo: string) => dress({ photo: photo.trim() })}
			/>
			<SliderRow label="Picture strength" value={look.photoOpacity} read={`screens.${which}.photoOpacity`} onChange={(photoOpacity: number) => dress({ photoOpacity }).screens[which].photoOpacity} />
			<SliderRow label="Picture blur" value={look.photoBlur} max={40} read={`screens.${which}.photoBlur`} onChange={(photoBlur: number) => dress({ photoBlur }).screens[which].photoBlur} />

			<Text style={[S.label, { marginTop: 4 }]}>Tint</Text>
			<Swatches label="Tint" colours={TEXT_COLOURS} value={look.tint} onPick={(tint: string) => dress({ tint })} />
			<SliderRow label="Tint strength" value={look.tintOpacity} read={`screens.${which}.tintOpacity`} onChange={(tintOpacity: number) => dress({ tintOpacity }).screens[which].tintOpacity} />

			<Text style={[S.label, { marginTop: 4 }]}>Frame</Text>
			<Swatches label="Frame" colours={FRAME_COLOURS} value={look.frame} onPick={(frame: string) => dress({ frame })} />
			<SliderRow label="Frame width" value={look.frameWidth} min={0} max={6} read={`screens.${which}.frameWidth`} onChange={(frameWidth: number) => dress({ frameWidth }).screens[which].frameWidth} />

			<Text style={[S.label, { marginTop: 6 }]}>Theme for this screen</Text>
			<View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: 2 }}>
				{THEMES.map((theme: any) => (
					<Chip key={theme.id} label={theme.name} on={(look.theme || '') === theme.id} onPress={() => dress({ theme: look.theme === theme.id ? '' : theme.id })} />
				))}
			</View>

			<Text style={[S.label, { marginTop: 8 }]}>Words on this screen</Text>
			<View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: 2 }}>
				{lines.map(word => (
					<Chip key={word} label={look.words?.[word]?.text || word} on={line === word} onPress={() => setLine(word)} />
				))}
			</View>

			<TextInput
				style={S.field}
				value={entry.text ?? ''}
				placeholder={line}
				placeholderTextColor="#6f6f76"
				onChangeText={(text: string) => put({ text })}
			/>
			<Text style={[S.label, { marginTop: 6 }]}>Text colour</Text>
			<Swatches label="Text colour" colours={TEXT_COLOURS} value={entry.colour ?? ''} onPick={(colour: string) => put({ colour })} />
			<SliderRow label="Text size" value={entry.size ?? 14} min={8} max={40} read={`screens.${which}.words.${line}.size`} onChange={(size: number) => put({ size }).screens[which].words[line].size} />
			<SliderRow label="Text fade" value={Math.round((entry.opacity ?? 1) * 100)} read={`screens.${which}.words.${line}.opacity`} onChange={(value: number) => Math.round((put({ opacity: value / 100 }).screens[which].words[line].opacity ?? 1) * 100)} />
			<SliderRow label="Move across" value={entry.x ?? 0} min={-80} max={80} read={`screens.${which}.words.${line}.x`} onChange={(x: number) => put({ x }).screens[which].words[line].x} />
			<SliderRow label="Move down" value={entry.y ?? 0} min={-80} max={80} read={`screens.${which}.words.${line}.y`} onChange={(y: number) => put({ y }).screens[which].words[line].y} />

			{isButton ? (
				<View>
					<Text style={[S.label, { marginTop: 6 }]}>Button fill</Text>
					<Swatches label="Button fill" colours={FILL_COLOURS} value={button.fill ?? ''} onPick={(fill: string) => shape({ fill })} />
					<SliderRow label="Button radius" value={button.radius ?? 6} max={30} read={`screens.${which}.buttons.${line}.radius`} onChange={(radius: number) => shape({ radius }).screens[which].buttons[line].radius} />
					<SliderRow label="Button height" value={button.height ?? 44} min={28} max={70} read={`screens.${which}.buttons.${line}.height`} onChange={(height: number) => shape({ height }).screens[which].buttons[line].height} />
				</View>
			) : null}
		</View>
	)
}

/**
 * The phone-shaped frame the preview and the editor both draw in.
 *
 * The screen inside is drawn at the phone's real size and scaled down as a
 * whole, so proportions, type sizes and spacing are the phone's own; the
 * scale is handed back so a drag can be measured in the same units.
 */
function PhoneFrame({ children }: { children: (scale: number, size: { width: number; height: number }) => any }) {
	const window = useWindowDimensions()
	const [box, setBox] = React.useState({ width: 0, height: 0 })
	const scale = box.width && box.height ? Math.min(box.width / window.width, box.height / window.height) : 0
	const width = window.width * scale
	const height = window.height * scale

	return (
		<View
			style={{
				flex: 1,
				minHeight: 0,
				minWidth: 0,
				alignItems: 'center',
				justifyContent: 'center',
				paddingHorizontal: 12,
				paddingVertical: 8,
			}}
			onLayout={(event: any) => {
				const { width: w, height: h } = event.nativeEvent.layout
				if (Math.abs(w - box.width) > 1 || Math.abs(h - box.height) > 1) setBox({ width: w, height: h })
			}}
		>
			{scale > 0 ? (
				<View
					style={{
						width,
						height,
						borderRadius: 22,
						overflow: 'hidden',
						borderWidth: 1,
						borderColor: 'rgba(255,255,255,0.12)',
						backgroundColor: '#000',
					}}
				>
					<View
						style={{
							position: 'absolute',
							left: 0,
							top: 0,
							width: window.width,
							height: window.height,
							transform: [
								{ translateX: (width - window.width) / 2 },
								{ translateY: (height - window.height) / 2 },
								{ scale },
							],
						}}
					>
						{children(scale, { width: window.width, height: window.height })}
					</View>
				</View>
			) : null}
		</View>
	)
}

const SHAPES: Array<[string, number]> = [
	['Pill', 999],
	['Rounded', 14],
	['Square', 4],
	['Capsule', 26],
	['Outline', 14],
]

const NAMES: Record<string, string> = {
	logo: 'Logo',
	heading: 'Heading',
	subtitle: 'Subtitle',
	register: 'Register',
	login: 'Log In',
}

/** What to call a piece in the editor's row of chips. */
/** The first plain colour inside a value that may be a gradient, for a swatch. */
export function plainColour(value: string | null | undefined): string {
	const text = String(value ?? '')
	const found = /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)/.exec(text)
	return found ? found[0] : 'transparent'
}

function nameOf(key: Piece, item: Item): string {
	if (NAMES[key]) return NAMES[key]
	if (item.kind === 'image') return 'Image'
	const words = String(item.text ?? '').trim().replace(/\s+/g, ' ')
	return words ? words.slice(0, 12) : 'Text'
}

export default function SettingsScreen(props: { api: any }) {
	const api = props.api
	const saved = api?.jsonStorage?.use?.() ?? {}
	// A copy in this screen's own state: the preview redraws the moment a control
	// moves, whatever the storage layer does with the write.
	const [settings, setLocal] = React.useState<Settings>(() => readSettings(saved))
	const [screen, setScreen] = React.useState<'preview' | 'general' | 'themes' | 'custom' | 'edit'>('preview')
	const [piece, setPiece] = React.useState<Piece>('heading')

	const set = (patch: Partial<Settings>) => {
		const next = { ...settings, ...patch }
		setLocal(next)
		api?.jsonStorage?.set?.(next)
		lastSettings.current = next
		return next
	}
	const setItem = (key: Piece, patch: Partial<Item>) =>
		set({ layout: { ...settings.layout, [key]: { ...settings.layout[key], ...patch } } })

	const preview = (scale: number, size: { width: number; height: number }) => (
		<LookScreen
			theme={themeById(settings.theme)}
			settings={settings}
			onLogin={() => {}}
			onRegister={() => {}}
			frame={size}
		/>
	)

	if (screen === 'themes') {
		return (
			<View style={S.page}>
				<Header title="Themes" onBack={() => setScreen('preview')} action="Done" onAction={() => setScreen('preview')} />
				<PhoneFrame>{preview}</PhoneFrame>
				<ScrollView style={{ maxHeight: 330 }} contentContainerStyle={S.body}>
					<Text style={S.sect}>The twelve</Text>
					<View style={S.card}>
						{THEMES.map((theme, index) => (
							<Row
								key={theme.id}
								title={theme.name}
								value={settings.theme === theme.id ? 'Selected' : ''}
								last={index === THEMES.length - 1}
								onPress={() => set({ theme: theme.id })}
							/>
						))}
					</View>
					<Text style={S.sect}>Custom</Text>
					<View style={S.card}>
						<Row title="Custom theme" sub="Shape, size, labels and colours" onPress={() => setScreen('custom')} last />
					</View>
				</ScrollView>
			</View>
		)
	}

	if (screen === 'custom') {
		const radius = settings.layout.register.radius ?? 14
		const shape = SHAPES.find(([, r]) => r === radius)?.[0] ?? 'Rounded'
		return (
			<View style={S.page}>
				<Header title="Custom theme" onBack={() => setScreen('preview')} action="Done" onAction={() => setScreen('preview')} />
				<PhoneFrame>{preview}</PhoneFrame>
				<ScrollView style={{ maxHeight: 330 }} contentContainerStyle={S.body}>
					<Text style={S.sect}>Background picture</Text>
					<View style={S.cardPad}>
						<Text style={S.label}>Picture for the whole screen</Text>
						<TextInput
							style={S.field}
							value={settings.photo ?? ''}
							placeholder="Paste an image link"
							placeholderTextColor="#6f6f76"
							autoCapitalize="none"
							onChangeText={(photo: string) => set({ photo: photo.trim() })}
						/>
						<Text style={{ color: C.muted, fontSize: 12, paddingTop: 6 }}>
							Behind everything, under the logo and the words. A GIF plays. Clear the field and the theme's own colour shows again.
						</Text>
						{/* Its own block: the label, then the track, clear of the note above
						    however many lines the note takes on a narrow phone. */}
						<View style={{ marginTop: 12 }}>
							<SliderRow
								label="Picture strength"
								value={settings.photoOpacity}
								read="photoOpacity"
								onChange={(photoOpacity: number) => set({ photoOpacity }).photoOpacity}
							/>
						</View>
					</View>
					<Text style={S.sect}>Logo background</Text>
					<View style={S.cardPad}>
						<Text style={S.label}>Picture behind the logo</Text>
						<TextInput
							style={S.field}
							value={settings.logoBackground ?? ''}
							placeholder="Paste an image link"
							placeholderTextColor="#6f6f76"
							autoCapitalize="none"
							onChangeText={(logoBackground: string) => set({ logoBackground: logoBackground.trim() })}
						/>
						<Text style={{ color: C.muted, fontSize: 12, paddingTop: 6 }}>
							Sits behind the logo, cut to the logo's box. A GIF plays. Clear the field to remove it.
						</Text>
					</View>
					<Text style={S.sect}>Button shape</Text>
					<View style={S.card}>
						<View style={S.chipRow}>
							{SHAPES.map(([label, r]) => (
								<Chip
									key={label}
									label={label}
									on={shape === label}
									onPress={() =>
										set({
											layout: {
												...settings.layout,
												register: { ...settings.layout.register, radius: r },
												login: { ...settings.layout.login, radius: r },
											},
										})
									}
								/>
							))}
						</View>
						<SliderRow
							label="Corner radius"
							value={Math.min(radius, 40)}
							max={40}
							onChange={(value: number) =>
								set({
									layout: {
										...settings.layout,
										register: { ...settings.layout.register, radius: value },
										login: { ...settings.layout.login, radius: value },
									},
								})
							}
						/>
					</View>
					<Text style={S.sect}>Labels</Text>
					<View style={S.cardPad}>
						<Text style={S.label}>Register button</Text>
						<TextInput
							style={S.field}
							value={settings.layout.register.text ?? ''}
							placeholder="Register"
							placeholderTextColor="#6f6f76"
							onChangeText={(text: string) => setItem('register', { text })}
						/>
						<Text style={[S.label, { marginTop: 14 }]}>Log In button</Text>
						<TextInput
							style={S.field}
							value={settings.layout.login.text ?? ''}
							placeholder="Log In"
							placeholderTextColor="#6f6f76"
							onChangeText={(text: string) => setItem('login', { text })}
						/>
					</View>
				</ScrollView>
			</View>
		)
	}

	if (screen === 'edit') {
		return (
			<EditScreen
				settings={settings}
				set={set}
				setItem={setItem}
				piece={piece}
				setPiece={setPiece}
				onAdd={() => {
					// One tap, one piece: a line of text he can move, resize, colour
					// and fade like any other, then turn into a picture if he wants.
					const added = addWidget(settings.layout, 'text')
					set({ layout: added.layout })
					setPiece(added.key)
				}}
				onDelete={() => {
					if (!isWidget(piece)) return
					set({ layout: removePiece(settings.layout, piece) })
					setPiece('heading')
				}}
				onDone={() => setScreen('preview')}
			/>
		)
	}

	if (screen === 'general') {
		return (
			<View style={S.page}>
				<Header title="Settings" onBack={() => setScreen('preview')} />
				<ScrollView contentContainerStyle={S.body}>
					<Text style={S.sect}>Look</Text>
					<View style={S.card}>
						<SliderRow label="Strength" value={settings.strength} read="strength" onChange={(strength: number) => set({ strength }).strength} />
						<SliderRow label="Brightness" value={settings.brightness} read="brightness" onChange={(brightness: number) => set({ brightness }).brightness} />
						<SliderRow label="Darkness" value={settings.darkness} read="darkness" onChange={(darkness: number) => set({ darkness }).darkness} />
						<SliderRow label="Grain" value={settings.grain} read="grain" onChange={(grain: number) => set({ grain }).grain} />
						<SliderRow label="Vignette" value={settings.vignette} read="vignette" onChange={(vignette: number) => set({ vignette }).vignette} />
					</View>

					<Text style={S.sect}>Photo</Text>
					<View style={S.card}>
						<PhotoLink
							value={settings.photo}
							onSet={(link: string) => {
								if (link) {
									set({ photo: link })
									log(`photo set by link: ${link.slice(0, 60)}`)
								} else {
									log('photo link: nothing pasted')
								}
							}}
							onClear={() => set({ photo: '' })}
						/>
						<SliderRow label="Photo strength" value={settings.photoOpacity} read="photoOpacity" onChange={(photoOpacity: number) => set({ photoOpacity }).photoOpacity} />
						<SliderRow label="Photo blur" value={settings.photoBlur} max={40} read="photoBlur" onChange={(photoBlur: number) => set({ photoBlur }).photoBlur} />
					</View>

					<Text style={S.sect}>This phone</Text>
					<View style={S.card}>
						<Row title="Copy log" sub="What the plugin has done" value="Copy" onPress={copyLog} />
						<Row title="Reload" sub="Picks up anything that needs a restart" value="Reload" onPress={() => reloadApp()} last />
					</View>
				</ScrollView>
			</View>
		)
	}

	// ---- preview: the home screen -------------------------------------------
	return (
		<View style={S.page}>
			<Header title={themeById(settings.theme).name} />

			<PhoneFrame>{preview}</PhoneFrame>

			<View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
				<View style={S.card}>
					<Row
						title="Use on the sign-in screen"
						sub={
							settings.standIn
								? 'On. The phone will show this instead of Discord\'s screen.'
								: 'Off. The phone still shows Discord\'s own screen.'
						}
						value={settings.standIn ? 'On' : 'Off'}
						onPress={() => set({ standIn: !settings.standIn })}
						last
					/>
				</View>
			</View>

			<View style={S.tabBar}>
				<Pressable style={S.tab} onPress={() => setScreen('themes')}>
					<Text style={S.tabText}>Themes</Text>
				</Pressable>
				<Pressable style={S.tab} onPress={() => setScreen('custom')}>
					<Text style={S.tabText}>Custom</Text>
				</Pressable>
				<Pressable style={S.tab} onPress={() => setScreen('edit')}>
					<Text style={S.tabText}>Edit</Text>
				</Pressable>
				<Pressable style={S.tab} onPress={() => setScreen('general')}>
					<Text style={S.tabText}>Settings</Text>
				</Pressable>
			</View>
		</View>
	)
}

/** The editor: every piece dragged into place, on the same scaled phone. */
const SNAP = 0.012

function snapTo(value: number, targets: number[]): number {
	for (const target of targets) {
		if (Math.abs(value - target) < SNAP) return target
	}
	return value
}

function EditScreen({ settings, set, setItem, piece, setPiece, onAdd, onDelete, onDone }: any) {
	const win = useWindowDimensions()
	const live = React.useRef<any>(null)
	live.current = { settings, setItem, setPiece, win }

	const origin = React.useRef({ x: 0, y: 0 })
	const scaleRef = React.useRef(1)
	const boxesRef = React.useRef<any>({})
	const [fit, setFit] = React.useState(1)

	const handlers = React.useMemo(() => {
		const make = (key: Piece) =>
			ReactNative.PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: () => {
					const { settings: now, setPiece: pick, win: window } = live.current
					pick(key)
					// Start from where the piece is drawn, not from the number that was
					// saved: the layout may have moved it to keep the screen tidy, and a
					// grab should pick it up where the eye sees it.
					const item = now.layout[key]
					const drawn = boxesRef.current?.[key]
					origin.current = drawn
						? {
								x: drawn.cx / window.width,
								y: (drawn.cy - drawn.height / 2 + item.size * 0.6) / window.height,
							}
						: { x: item.x, y: item.y }
				},
				onPanResponderMove: (_: any, gesture: any) => {
					const { setItem: move, win: window, settings: now } = live.current
					const scale = scaleRef.current || 1
					// Both axes, always: the finger goes where it goes. The piece is
					// kept whole inside the phone, so no drag can push it off.
					const nx = origin.current.x + gesture.dx / scale / window.width
					const ny = origin.current.y + gesture.dy / scale / window.height
					const spot = placeAt(
						now.layout[key],
						key,
						nx,
						ny,
						window.width,
						window.height,
						boxesRef.current?.[key]?.height,
					)
					move(key, spot)
				},
				onPanResponderRelease: () => {},
				onPanResponderTerminate: () => {},
			}).panHandlers
		// Every piece, not the five by name: a piece he adds must drag exactly the
		// way the built-ins do, and a new one only exists once it is in the layout.
		const map: Record<string, any> = {}
		for (const key of Object.keys(live.current.settings.layout)) map[key] = make(key)
		return map
	}, [Object.keys(settings.layout).join(',')])

	const theme = themeById(settings.theme)
	const isScreen = piece === ('loginScreen' as any) || piece === ('registerScreen' as any)
	const which: 'login' | 'register' = piece === ('registerScreen' as any) ? 'register' : 'login'
	const look: any = (settings.screens as any)?.[which] ?? { photo: '', photoOpacity: 60, photoBlur: 0, tint: '', tintOpacity: 0, frame: '', frameWidth: 1 }
	const dress = (patch: any) => set({ screens: { ...(settings.screens as any), [which]: { ...look, ...patch } } } as any)
	const mine = piece === 'login' ? 'login' : 'register'
	const item: Item = settings.layout[piece] ?? settings.layout.heading
	const isText = isTextKind(item.kind)
	const isButton = item.kind === 'button'
	const hasPicture = item.kind === 'image' || item.kind === 'logo' || isWidget(piece)

	return (
		<View style={S.page}>
			<Header title="Edit layout" onBack={onDone} action="Done" onAction={onDone} />

			<PhoneFrame>
				{(scale: number, size: { width: number; height: number }) => {
					scaleRef.current = scale
					return (
						<LookScreen
							theme={themeById(settings.theme)}
							settings={settings}
							onLogin={() => {}}
							onRegister={() => {}}
							frame={size}
							editing={{
								selected: piece,
								handlers,
								sink: (boxes: any) => {
									boxesRef.current = boxes
								},
								onFit: setFit,
							}}
						/>
					)
				}}
			</PhoneFrame>

			<View style={{ backgroundColor: '#111113', borderTopWidth: 1, borderTopColor: C.line }}>
				{/* Wrapped, not scrolled sideways: a chip for a piece he adds must never
				    sit off the edge where he cannot see or tap it. */}
				<View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingTop: 8 }}>
					{pieces(settings.layout).map((key) => (
						<Chip key={key} label={nameOf(key, settings.layout[key])} on={piece === key} onPress={() => setPiece(key)} />
					))}
					<Chip label="+ Add" on={false} onPress={onAdd} />
				</View>

				{/* Discord's own two screens, on a row of their own so they cannot be
				    mistaken for the welcome screen's pieces, which include chips called
				    Log In and Register. */}
				<View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: 12, paddingTop: 2 }}>
					<Text style={{ color: C.muted, fontSize: 11, marginRight: 8 }}>Discord's own screens</Text>
					<Chip label="Log In screen" on={piece === ('loginScreen' as any)} onPress={() => setPiece('loginScreen' as any)} />
					<Chip label="Register screen" on={piece === ('registerScreen' as any)} onPress={() => setPiece('registerScreen' as any)} />
				</View>

				{fit < 0.985 ? (
					<Text style={{ color: C.muted, fontSize: 12, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 2 }}>
						Drawn at {Math.round(fit * 100)}% so it all fits the phone
					</Text>
				) : null}

				{isScreen ? <ScreenPanel which={which} look={look} dress={dress} /> : null}

				<ScrollView style={{ maxHeight: isScreen ? 0 : 220 }} contentContainerStyle={{ paddingBottom: 18 }}>
					<SliderRow label="Size" value={item.size} min={8} max={140} read={`layout.${piece}.size`} onChange={(size: number) => setItem(piece, { size }).layout[piece].size} />
					<SliderRow
						label="Opacity"
						value={Math.round((item.opacity ?? 1) * 100)}
						read={`layout.${piece}.opacity`}
						onChange={(value: number) => Math.round((setItem(piece, { opacity: value / 100 }).layout[piece].opacity ?? 1) * 100)}
					/>
					<SliderRow
						label="Width"
						value={Math.round(item.w * 100)}
						min={10}
						max={100}
						read={`layout.${piece}.w`}
						onChange={(value: number) => Math.round(setItem(piece, { w: value / 100 }).layout[piece].w * 100)}
					/>
					{isWidget(piece) ? (
						<SliderRow
							label="Height"
							value={Math.round(item.h ?? 48)}
							min={16}
							max={600}
							read={`layout.${piece}.h`}
							onChange={(h: number) => setItem(piece, { h }).layout[piece].h}
						/>
					) : null}
					{isButton || isWidget(piece) ? (
						<SliderRow
							label="Corner radius"
							value={item.radius ?? (item.kind === 'button' ? 14 : 12)}
							max={100}
							read={`layout.${piece}.radius`}
							onChange={(radius: number) => setItem(piece, { radius }).layout[piece].radius}
						/>
					) : null}

					{item.kind === 'logo' ? (
						<View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
							{/* Beside the shapes, not instead of them: the shape gives the outline
							    and the radius rounds that outline's corners. With no shape
							    picked it rounds the logo's own box. */}
							<SliderRow
								label="Corner radius"
								value={item.radius ?? 0}
								max={100}
								read={`layout.${piece}.radius`}
								onChange={(radius: number) => setItem(piece, { radius }).layout[piece].radius}
							/>
							<Text style={S.label}>Shape</Text>
							<View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
								{availableShapes().map(([id, label]) => {
									const on = item.shape === id
									const cut = cutFor(id, 36)
									const svg = cut ? svgParts() : null
									const fill = item.bg && item.bg !== 'none' ? item.bg : 'rgba(255,255,255,0.16)'
									return (
										<Pressable
											key={id}
											accessibilityLabel={`Shape ${label}`}
											onPress={() => setItem(piece, { shape: id })}
											style={{ alignItems: 'center', marginRight: 6, marginBottom: 10 }}
										>
											{/* The tile draws the shape itself, filled: a star reads as a
											    star and a leaf as a leaf, not as a rounded square. */}
											<View
												style={{
													width: 46,
													height: 46,
													alignItems: 'center',
													justifyContent: 'center',
													borderRadius: 12,
													borderWidth: 2,
													borderColor: on ? C.accent : 'transparent',
												}}
											>
												{cut && svg ? (
													<svg.Svg width={36} height={36}>
														<svg.Path d={cut} fill={fill} />
													</svg.Svg>
												) : (
													<View style={{ width: 36, height: 36, ...shapeCorners(id, 36), backgroundColor: fill }} />
												)}
											</View>
											<Text style={{ color: on ? C.text : C.muted, fontSize: 9, marginTop: 4, width: 54, textAlign: 'center' }}>{label}</Text>
										</Pressable>
									)
								})}
							</View>
						</View>
					) : null}

					{isWidget(piece) ? (
						<View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8 }}>
							<Chip label="Text" on={item.kind !== 'image'} onPress={() => setItem(piece, { kind: 'text' })} />
							<Chip label="Image" on={item.kind === 'image'} onPress={() => setItem(piece, { kind: 'image' })} />
						</View>
					) : null}

					{isText ? (
						<View style={{ paddingHorizontal: 16, paddingTop: 6 }}>
							<Text style={S.label}>Words</Text>
							<TextInput
								style={S.field}
								value={item.text ?? ''}
								placeholder="Type the words"
								placeholderTextColor="#6f6f76"
								multiline={piece === 'subtitle'}
								onChangeText={(text: string) => setItem(piece, { text })}
							/>
						</View>
					) : null}

					{/* Every piece can be recoloured, the logo included. */}
					<View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
						{isButton || isWidget(piece) || item.kind === 'logo' ? (
							<ColourButton
								label={isButton ? 'Background colour' : 'Fill colour'}
								value={item.bg ?? ''}
								fallback={isButton ? plainColour(mine === 'login' ? theme.loginBackground : theme.registerBackground) : 'transparent'}
								onChange={(bg: string) => setItem(piece, { bg })}
							/>
						) : null}
						{isWidget(piece) ? (
							<>
								<SliderRow
									label="Border width"
									value={item.borderWidth ?? 0}
									max={8}
									read={`layout.${piece}.borderWidth`}
									onChange={(borderWidth: number) => setItem(piece, { borderWidth }).layout[piece].borderWidth}
								/>
								<ColourButton
									label="Border colour"
									value={item.border ?? ''}
									fallback="transparent"
									onChange={(border: string) => setItem(piece, { border })}
								/>
							</>
						) : null}
						<ColourButton
							label={item.kind === 'logo' ? 'Logo colour' : isText ? 'Text colour' : 'Colour'}
							value={item.colour ?? ''}
							fallback={plainColour(
								item.kind === 'logo'
									? '#ffffff'
									: isButton
										? mine === 'login'
											? theme.loginColour
											: theme.registerColour
										: item.kind === 'text'
											? '#ffffff'
											: item.kind === 'heading'
												? theme.headingColour
												: theme.subColour,
							)}
							onChange={(colour: string) => setItem(piece, { colour })}
						/>
						{hasPicture ? (
							<>
								<Text style={[S.label, { marginTop: 12 }]}>{item.kind === 'logo' ? 'Logo picture' : 'Picture'}</Text>
								<TextInput
									style={S.field}
									value={item.image ?? ''}
									placeholder="Paste an image link"
									placeholderTextColor="#6f6f76"
									autoCapitalize="none"
									onChangeText={(image: string) => {
										const link = image.trim()
										// A link on a widget is its content: the piece becomes a picture
										// the moment one is pasted, rather than needing the switch first.
										setItem(piece, isWidget(piece) && link ? { image: link, kind: 'image' } : { image: link })
									}}
								/>
								<Text style={{ color: C.muted, fontSize: 12, paddingTop: 6 }}>
									{item.kind === 'logo'
										? "A picture takes the Discord logo's place. The colour above tints the Discord logo only."
										: 'Any link the phone can load. A GIF plays.'}
								</Text>
							</>
						) : null}
					</View>

					<View style={S.buttonRow}>
						<Pressable style={S.button} onPress={() => setItem(piece, DefaultLayout[piece])}>
							<Text style={S.buttonText}>Reset</Text>
						</Pressable>
						<Pressable style={S.button} onPress={() => setItem(piece, { x: 0.5 })}>
							<Text style={S.buttonText}>Centre</Text>
						</Pressable>
						<Pressable style={S.button} onPress={() => setItem(piece, { visible: !item.visible })}>
							<Text style={S.buttonText}>{item.visible ? 'Hide' : 'Show'}</Text>
						</Pressable>
						{isWidget(piece) ? (
							<Pressable style={S.button} onPress={onDelete}>
								<Text style={[S.buttonText, { color: '#ff6b6b' }]}>Delete</Text>
							</Pressable>
						) : null}
					</View>
				</ScrollView>
			</View>
		</View>
	)
}
