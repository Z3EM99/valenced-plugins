import { Design } from '@valenced/discord/design'
import { reloadApp } from '@valenced/modules/native/app'
import { React, ReactNative } from '@valenced/react'
import { copyLog, log } from './log'
import { pickPhoto } from './picker'
import { probePicker } from './probe'
import { LookScreen } from './screen'
import { DefaultLayout, DefaultSettings, readSettings } from './store'
import { THEMES, themeById } from './themes'
import type { Item, Piece, Settings } from './store'

/**
 * The settings, in the shape of One UI: one General page, a theme picker, a
 * custom page, and an editor where the pieces are placed by hand.
 */

const { ScrollView, View, Text, Pressable, TextInput, useWindowDimensions } = ReactNative as any
const { Slider } = Design as any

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
	page: { flex: 1, backgroundColor: C.bg },
	body: { paddingHorizontal: 16, paddingBottom: 40 },
	sect: { color: C.muted, fontSize: 12.5, fontWeight: '600', marginTop: 16, marginBottom: 7, marginLeft: 12 },
	card: { backgroundColor: C.card, borderRadius: 26, paddingVertical: 4, marginBottom: 4, overflow: 'hidden' },
	cardPad: { backgroundColor: C.card, borderRadius: 26, padding: 16, marginBottom: 4 },
	row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, minHeight: 56 },
	rowLine: { borderTopWidth: 1, borderTopColor: C.line },
	rowTitle: { color: C.text, fontSize: 15.5, fontWeight: '500' },
	rowSub: { color: C.muted, fontSize: 12.5, marginTop: 3 },
	value: { color: '#9a9aa1', fontSize: 14.5 },
	chev: { color: '#6f6f76', fontSize: 18, marginLeft: 6 },
	header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
	back: { color: C.text, fontSize: 22, marginRight: 10 },
	title: { color: C.text, fontSize: 26, fontWeight: '700', flex: 1 },
	action: { color: C.accent, fontSize: 15, fontWeight: '600' },
	chipRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
	chip: { height: 34, paddingHorizontal: 15, borderRadius: 17, backgroundColor: C.card2, marginRight: 8, marginBottom: 8, justifyContent: 'center' },
	chipOn: { backgroundColor: C.accent },
	chipText: { color: '#d6d6db', fontSize: 13.5, fontWeight: '500' },
	chipTextOn: { color: '#ffffff' },
	field: { backgroundColor: C.card2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: C.text, fontSize: 15.5 },
	label: { color: C.muted, fontSize: 12.5, marginBottom: 7 },
	button: { height: 50, borderRadius: 16, backgroundColor: C.card2, alignItems: 'center', justifyContent: 'center', flex: 1 },
	buttonOn: { backgroundColor: C.accent },
	buttonText: { color: C.text, fontSize: 15.5, fontWeight: '600' },
	buttonRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12 },
	sliderWrap: { paddingHorizontal: 18, paddingBottom: 10 },
	sliderLabel: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
	preview: { height: 220, borderRadius: 22, overflow: 'hidden', marginHorizontal: 16, marginTop: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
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

function SliderRow({ label, value, min = 0, max = 100, step = 1, onChange }: any) {
	return (
		<View style={S.sliderWrap}>
			<View style={S.sliderLabel}>
				<Text style={S.rowTitle}>{label}</Text>
				<Text style={S.value}>{Math.round(value)}</Text>
			</View>
			<Slider value={value} minimumValue={min} maximumValue={max} step={step} onValueChange={onChange} />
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

const SHAPES: Array<[string, number]> = [
	['Pill', 999],
	['Rounded', 14],
	['Square', 4],
	['Capsule', 26],
	['Outline', 14],
]

const PIECES: Array<[Piece, string]> = [
	['logo', 'Logo'],
	['heading', 'Heading'],
	['subtitle', 'Subtitle'],
	['register', 'Register'],
	['login', 'Log In'],
]

export default function SettingsScreen(props: { api: any }) {
	const api = props.api
	const saved = api?.jsonStorage?.use?.() ?? {}
	const settings = readSettings(saved)
	const [screen, setScreen] = React.useState<'general' | 'themes' | 'custom' | 'edit'>('general')
	const [piece, setPiece] = React.useState<Piece>('heading')

	const set = (patch: Partial<Settings>) => api?.jsonStorage?.set?.({ ...settings, ...patch })
	const setItem = (key: Piece, patch: Partial<Item>) =>
		set({ layout: { ...settings.layout, [key]: { ...settings.layout[key], ...patch } } })

	if (screen === 'themes') {
		return (
			<View style={S.page}>
				<Header title="Themes" onBack={() => setScreen('general')} action="Done" onAction={() => setScreen('general')} />
				<ScrollView contentContainerStyle={S.body}>
					<View style={S.preview}>
						<LookScreen theme={themeById(settings.theme)} settings={settings} onLogin={() => {}} onRegister={() => {}} />
					</View>
					<Text style={[S.sect, { marginTop: 16 }]}>The twelve</Text>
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
				<Header title="Custom theme" onBack={() => setScreen('themes')} action="Save" onAction={() => setScreen('general')} />
				<ScrollView contentContainerStyle={S.body}>
					<View style={S.preview}>
						<LookScreen theme={themeById(settings.theme)} settings={settings} onLogin={() => {}} onRegister={() => {}} />
					</View>

					<Text style={S.sect}>Button shape</Text>
					<View style={S.card}>
						<View style={S.chipRow}>
							{SHAPES.map(([label, r]) => (
								<Chip
									key={label}
									label={label}
									on={shape === label}
									onPress={() => {
										set({
											layout: {
												...settings.layout,
												register: { ...settings.layout.register, radius: r },
												login: { ...settings.layout.login, radius: r },
											},
										})
									}}
								/>
							))}
						</View>
						<SliderRow
							label="Corner radius"
							value={Math.min(radius, 40)}
							max={40}
							onChange={(value: number) => {
								set({
									layout: {
										...settings.layout,
										register: { ...settings.layout.register, radius: value },
										login: { ...settings.layout.login, radius: value },
									},
								})
							}}
						/>
						<SliderRow label="Height" value={settings.layout.register.size * 3.4} min={34} max={90} onChange={(value: number) => {
							set({
								layout: {
									...settings.layout,
									register: { ...settings.layout.register, size: value / 3.4 },
									login: { ...settings.layout.login, size: value / 3.4 },
								},
							})
						}} />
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
				onDone={() => setScreen('general')}
			/>
		)
	}

	return (
		<View style={S.page}>
			<Header title="General" />
			<ScrollView contentContainerStyle={S.body}>
				<Text style={S.sect}>Theme</Text>
				<View style={S.card}>
					<Row
						title={themeById(settings.theme).name}
						sub={settings.theme === 'custom' ? 'Your own' : 'One of the twelve looks'}
						value="Change"
						onPress={() => setScreen('themes')}
						last
					/>
				</View>

				<Text style={S.sect}>Look</Text>
				<View style={S.card}>
					<SliderRow label="Strength" value={settings.strength} onChange={(strength: number) => set({ strength })} />
					<SliderRow label="Brightness" value={settings.brightness} onChange={(brightness: number) => set({ brightness })} />
					<SliderRow label="Darkness" value={settings.darkness} onChange={(darkness: number) => set({ darkness })} />
					<SliderRow label="Grain" value={settings.grain} onChange={(grain: number) => set({ grain })} />
					<SliderRow label="Vignette" value={settings.vignette} onChange={(vignette: number) => set({ vignette })} />
				</View>

				<Text style={S.sect}>Photo</Text>
				<View style={S.card}>
					<Row
						title="Choose from gallery"
						sub={settings.photo ? 'A photo is set' : 'Pick a photo from your phone'}
						onPress={async () => {
							const picked = await pickPhoto()
							if (picked.uri) set({ photo: picked.uri })
							else log(picked.note)
						}}
					/>
					<Row title="Clear the photo" sub="Back to the plain sky" onPress={() => set({ photo: '' })} last />
				</View>

				<Text style={S.sect}>Buttons</Text>
				<View style={S.card}>
					<Row title="Shape" value={String(settings.layout.register.radius ?? 14)} onPress={() => setScreen('custom')} />
					<Row title="Register label" value={settings.layout.register.text ?? 'Register'} onPress={() => setScreen('custom')} />
					<Row title="Log In label" value={settings.layout.login.text ?? 'Log In'} onPress={() => setScreen('custom')} />
				</View>
				<View style={S.card}>
					<Row title="Edit layout" sub="Move and resize every piece" onPress={() => setScreen('edit')} last />
				</View>

				<Text style={S.sect}>This phone</Text>
				<View style={S.card}>
					<Row
						title="Draw the plugin's screen"
						sub={settings.standIn ? 'On' : 'Off: Discord draws its own screen'}
						value={settings.standIn ? 'On' : 'Off'}
						onPress={() => set({ standIn: !settings.standIn })}
					/>
					<Row
						title="Check the photo picker"
						sub="Writes what it can reach into the log"
						value="Check"
						onPress={() => probePicker()}
					/>
					<Row title="Copy log" sub="What the plugin has done" value="Copy" onPress={copyLog} />
					<Row title="Reload" sub="Applies changes to the sign-in screen" value="Reload" onPress={() => reloadApp()} last />
				</View>
			</ScrollView>
		</View>
	)
}

/** The editor: every piece dragged into place by hand. */
function EditScreen({ settings, set, setItem, piece, setPiece, onDone }: any) {
	const { width, height } = useWindowDimensions()
	const area = { width, height: height - 150 }
	const item: Item = settings.layout[piece]

	const dragStart = React.useRef({ x: item.x, y: item.y })

	const makeResponder = (key: Piece) =>
		ReactNative.PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponder: () => true,
			onPanResponderGrant: () => {
				dragStart.current = { x: settings.layout[key].x, y: settings.layout[key].y }
				setPiece(key)
			},
			onPanResponderMove: (_: any, gesture: any) => {
				const nextX = Math.max(0.05, Math.min(0.95, dragStart.current.x + gesture.dx / area.width))
				const nextY = Math.max(0.04, Math.min(0.97, dragStart.current.y + gesture.dy / area.height))
				setItem(key, { x: nextX, y: nextY })
			},
		}).panHandlers

	const responders = React.useMemo(
		() => ({
			logo: makeResponder('logo'),
			heading: makeResponder('heading'),
			subtitle: makeResponder('subtitle'),
			register: makeResponder('register'),
			login: makeResponder('login'),
		}),
		[settings.layout],
	)

	return (
		<View style={S.page}>
			<Header title="Edit layout" onBack={onDone} action="Done" onAction={onDone} />

			<View style={{ height: area.height, overflow: 'hidden' }}>
				<LookScreen theme={themeById(settings.theme)} settings={settings} onLogin={() => {}} onRegister={() => {}} />

				{PIECES.map(([key]) => {
					const it = settings.layout[key]
					if (!it.visible) return null
					const boxWidth = key === 'logo' ? it.size : it.w * area.width
					const boxHeight = key === 'logo' ? it.size * 0.77 : key === 'register' || key === 'login' ? it.size * 3.4 : it.size * 1.6
					const left = it.x * area.width - boxWidth / 2
					const top = it.y * area.height - boxHeight / 2
					const on = piece === key
					return (
						<View
							key={key}
							{...responders[key]}
							style={{
								position: 'absolute',
								left,
								top,
								width: boxWidth,
								height: boxHeight,
								borderWidth: on ? 2 : 1,
								borderColor: on ? C.accent : 'rgba(255,255,255,0.18)',
								borderStyle: on ? 'solid' : 'dashed',
								borderRadius: 8,
								backgroundColor: on ? 'rgba(62,123,250,0.10)' : 'transparent',
							}}
						/>
					)
				})}
			</View>

			<View style={{ flex: 1 }}>
				<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8 }}>
					{PIECES.map(([key, label]) => (
						<Chip key={key} label={label} on={piece === key} onPress={() => setPiece(key)} />
					))}
				</ScrollView>

				<ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
					<SliderRow label="Size" value={item.size} min={10} max={120} onChange={(size: number) => setItem(piece, { size })} />
					<SliderRow
						label="Opacity"
						value={(item.opacity ?? 1) * 100}
						onChange={(value: number) => setItem(piece, { opacity: value / 100 })}
					/>
					<SliderRow
						label="Width"
						value={item.w * 100}
						min={10}
						max={100}
						onChange={(value: number) => setItem(piece, { w: value / 100 })}
					/>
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
					</View>
				</ScrollView>
			</View>
		</View>
	)
}
