import { LOGIN_LINES, REGISTER_EMAIL_LINES, REGISTER_PHONE_LINES, SEGMENTS } from './store'
import { Design } from '@valenced/discord/design'
import { reloadApp } from '@valenced/modules/native/app'
import { React, ReactNative } from '@valenced/react'
import { copyLog, log } from './log'
import { MARK } from './assets'
import { ColourButton } from './colourpicker'
import { availableShapes, cutFor, shapeCorners, svgParts } from './shapes'
import { placeAt } from './layout'
import { LookScreen } from './screen'
import { DefaultLayout, DefaultScreenLook, addWidget, isTextKind, isWidget, pieces, readSettings, removePiece, widget } from './store'
import { redraw } from './redraw'
import { dressTree } from './screens'
import { THEMES, themeById } from './themes'
import type { Item, Kind, Piece, ScreenLook, Settings } from './store'

/**
 * The settings, in the shape of One UI, built around a preview.
 *
 * The preview is the plugin's own sign-in screen, drawn by the same code the
 * real one uses, so what is seen here is what the phone will show. Everything
 * is done here first; putting it on the real sign-in screen is a separate act.
 */

const { ScrollView, View, Text, Pressable, TextInput, Image, useWindowDimensions } = ReactNative as any

/** Fills the phone, for the tint, the frame and the stand-in form. */
const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const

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
	// The leave-without-saving question: over the page, under his thumb.
	// Over everything on the page, the phone included: the question is asked
	// before anything else can be touched.
	askWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 100, elevation: 20, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center', padding: 24 },
	askCard: { width: '100%', maxWidth: 380, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 20 },
	askTitle: { color: C.text, fontSize: 17, fontWeight: '700' },
	askSub: { color: C.muted, fontSize: 13, lineHeight: 19, paddingTop: 8, paddingBottom: 16 },
	askPrimary: { backgroundColor: '#ff6b6b', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
	askPrimaryText: { color: '#1a1010', fontSize: 15, fontWeight: '700' },
	askSecond: { paddingVertical: 12, alignItems: 'center', marginTop: 6 },
	askSecondText: { color: C.text, fontSize: 15, fontWeight: '600' },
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
	title: { color: C.text, fontSize: 24, fontWeight: '700' },
	titleSub: { color: C.muted, fontSize: 12, marginTop: 1 },
	gear: { color: C.text, fontSize: 21, marginRight: 16 },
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
	// Raised off the bottom edge: on his phone the bar sat under the gesture strip.
	tabBar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#0b0b0d', paddingBottom: 18 },
	tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
	tabText: { color: C.muted, fontSize: 12, fontWeight: '600' },
	tabTextOn: { color: C.accent },
	tabSub: { color: '#6f6f76', fontSize: 9.5, marginTop: 1 },
	standIn: { color: C.muted, fontSize: 11.5, lineHeight: 16, paddingHorizontal: 18, paddingBottom: 4 },
}

function Header({ title, sub, onBack, onGear, action, onAction }: any) {
	return (
		<View style={S.header}>
			{onBack ? (
				<Pressable onPress={onBack} hitSlop={12}>
					<Text style={S.back}>‹</Text>
				</Pressable>
			) : null}
			<View style={{ flex: 1 }}>
				<Text style={S.title}>{title}</Text>
				{sub ? <Text style={S.titleSub}>{sub}</Text> : null}
			</View>
			{onGear ? (
				<Pressable onPress={onGear} hitSlop={12} accessibilityLabel="Settings">
					<Text style={S.gear}>⚙</Text>
				</Pressable>
			) : null}
			{action ? (
				<Pressable onPress={onAction} hitSlop={12} accessibilityLabel={`${action} changes`}>
					<Text style={S.action}>{action}</Text>
				</Pressable>
			) : null}
		</View>
	)
}

function Row({ title, sub, value, valueOn, onPress, last }: any) {
	return (
		<Pressable onPress={onPress} style={[S.row, !last && S.rowLine]}>
			<View style={{ flex: 1 }}>
				<Text style={S.rowTitle}>{title}</Text>
				{sub ? <Text style={S.rowSub}>{sub}</Text> : null}
			</View>
			{value ? <Text style={[S.value, valueOn && { color: C.accent, fontWeight: '600' }]}>{value}</Text> : null}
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


/**
 * A colour row: one button that opens the whole list - the wheel, the brightness
 * and the code - and nothing else. The quick swatches are gone at his word; this
 * is the one control every row carries now.
 */
function Swatches({ colours, value, onPick, label }: any) {
	return (
		<View style={{ marginTop: 2 }}>
			<ColourButton label="More colours" a11y={`${label} more colours`} value={value} fallback={value || '#3E7BFA'} onChange={onPick} />
		</View>
	)
}

const TEXT_COLOURS = ['', '#ffffff', '#e3c894', '#c6ccd8', '#00a8fc', '#ff6b6b', '#000000']
const FILL_COLOURS = ['', '#ffffff', '#1e1f22', '#3E7BFA', '#e3c894', '#000000']

/**
 * Discord's two screens, under the same three tabs as his own page.
 *
 * Settings chooses which of the three the whole plugin is editing. Whichever it
 * is, the same three tabs are there: Themes picks its theme, Custom builds its
 * backdrop, Edit works through every line on it. The phone sits on top of each,
 * showing that screen as it stands: his backdrop with Discord's form over it,
 * drawn as a stand-in in Discord's own order and dressed by the same rules the
 * plugin applies to the real form.
 */

/** Discord's form, line by line, as the preview draws it. */
const FORM: Record<string, Array<[string, string]>> = {
	login: [
		['heading', 'Welcome back!'],
		['sub', "We're so excited to see you again!"],
		['field', 'Email or Phone Number'],
		['field', 'Password'],
		['link', 'Forgot your password?'],
		['link', 'Use a password manager?'],
		['divider', 'or'],
		['button', 'Log In'],
		['link', 'Log in with Passkey'],
	],
	registerEmail: [
		['heading', 'Create an account'],
		['sub', 'Enter phone or email'],
		['segments', 'Phone|Email'],
		['field', 'Email'],
		['field', 'Email'],
		['button', 'Next'],
	],
	registerPhone: [
		['heading', 'Create an account'],
		['sub', 'Enter phone or email'],
		['segments', 'Phone|Email'],
		['field', 'Phone Number'],
		['field', 'Phone Number'],
		['button', 'Next'],
	],
}

/**
 * Discord's form, line by line, as the preview draws it.
 *
 * With `grab` set - which is the Edit tab and only the Edit tab - every line also
 * takes a finger: the touch picks that line and a drag moves it, writing the same
 * two offsets the sliders read. Each line reports its box so a drag can be kept
 * inside the phone, and the chosen line wears a dashed edge so it is clear what a
 * finger would pick up.
 */
/** A button on the preview: its background clears while it is held. */
function PreviewButton({ skin, children, style, onPressIn, onPressOut }: any) {
	const [held, setHeld] = React.useState(false)
	return (
		<Pressable
			onPress={() => {}}
			onPressIn={(event: any) => {
				setHeld(true)
				onPressIn?.(event)
			}}
			onPressOut={(event: any) => {
				setHeld(false)
				onPressOut?.(event)
			}}
			style={[skin, style, held ? { backgroundColor: 'transparent' } : null]}
			accessibilityRole="button"
		>
			{children}
		</Pressable>
	)
}

function standIn(which: string, grab?: any) {
	const rows = FORM[which] ?? FORM.login
	const line = (word: string, element: any) => {
		if (!grab) return element
		return React.cloneElement(element, {
			...grab.props(word),
			onLayout: (event: any) => grab.measure(word, event),
			style: [element.props.style, grab.style(word)],
		})
	}
	const lines = rows.map(([kind, text]) => {
		if (kind === 'heading') return line(text, <Text key={text} style={{ color: '#f2f3f5', fontSize: 24, fontWeight: '700' }}>{text}</Text>)
		if (kind === 'sub') return line(text, <Text key={text} style={{ color: '#b5bac1', fontSize: 14, marginTop: 6 }}>{text}</Text>)
		if (kind === 'field')
			// The field itself never takes the finger: on a phone a text field keeps
			// the touch for its keyboard, and the line never moved. The box around it
			// is the line he drags, and the field is only what is drawn inside.
			return line(
				text,
				// The box is the line: it carries the words, the handlers and the place
				// he moves, and the field inside it is only what is drawn. The offset
				// used to land on the field inside, so the box stayed behind and the
				// touch went on being taken where the field used to be.
				<View key={text} placeholder={text} accessibilityLabel={text} style={{ marginTop: 14 }}>
					<TextInput
						placeholderTextColor="#8b8b92"
						editable={false}
						pointerEvents="none"
						style={{ height: 44, paddingHorizontal: 12, borderRadius: 6, backgroundColor: '#1e1f22', color: '#dbdee1', fontSize: 15 }}
					/>
				</View>,
			)
		if (kind === 'link') return line(text, <Text key={text} style={{ color: '#00a8fc', fontSize: 13, marginTop: 10 }}>{text}</Text>)
		if (kind === 'divider') return line(text, <Text key={text} style={{ color: '#8b8b92', fontSize: 12, marginTop: 12 }}>{text}</Text>)
		if (kind === 'segments')
			// The switch itself is a line he can pick up and shape, and each word in
			// it is still its own line: the box is one thing, the words another.
			return line(
				text,
				<View key={text} style={{ flexDirection: 'row', marginTop: 16, backgroundColor: '#1e1f22', borderRadius: 8, padding: 4 }}>
					{text.split('|').map((word) =>
						line(word, <Text key={word} style={{ flex: 1, textAlign: 'center', paddingVertical: 8, fontSize: 13, color: '#b5bac1' }}>{word}</Text>),
					)}
				</View>,
			)
		if (kind === 'button') {
			// A drawn button, not a pressable one: on this page the finger is for
			// placing it, and a press must never fire Discord's own action.
			const skin = { marginTop: 18, height: 44, borderRadius: 6, backgroundColor: '#5865f2', alignItems: 'center', justifyContent: 'center' }
			// Marked as a button even when it is not pressable here, so the dressing
			// puts its offset on the button instead of on the words inside it.
			const asButton = { accessibilityRole: 'button' }
			const label = <Text style={{ color: '#ffffff', fontSize: 15, fontWeight: '700' }}>{text}</Text>
			return grab ? (
				line(text, <View key={text} style={skin} accessibilityRole="button">{label}</View>)
			) : (
				line(text, <PreviewButton key={text} style={skin} skin={skin}>{label}</PreviewButton>)
			)
		}
		return null
	})
	return <View style={{ paddingHorizontal: 34, paddingTop: which === 'login' ? 150 : 120 }}>{lines}</View>
}

/** The welcome screen's settings with every piece hidden: only the backdrop. */
function backdropOnly(settings: Settings, look: ScreenLook): any {
	const layout: any = {}
	for (const key of Object.keys(settings.layout)) layout[key] = { ...(settings.layout as any)[key], visible: false }
	return {
		...settings,
		layout,
		// Each screen's backdrop is its own, picture and colour: nothing is taken
		// from the welcome screen, so clearing one never changes another.
		photo: look.photo ?? '',
		photoOpacity: look.photoOpacity ?? 100,
		photoBlur: look.photoBlur ?? 0,
		screenBg: look.bg ?? '',
		bgStrength: look.bgStrength ?? 100,
	}
}

/** The phone on one of Discord's screens: his backdrop, with the form over it. */
function screenPreview(which: string, settings: Settings, look: any, grab?: any) {
	const theme = themeById(look.theme || settings.theme)
	const shown = backdropOnly(settings, look)
	const tint = Math.max(0, Math.min(1, (look.tintOpacity ?? 0) / 100))
	return (_scale: number, size: { width: number; height: number }) => (
		<View style={{ width: size.width, height: size.height }}>
			<LookScreen theme={theme} settings={shown} onLogin={() => {}} onRegister={() => {}} frame={size} />
			{look.tint ? <View style={[FILL, { backgroundColor: look.tint, opacity: tint }]} /> : null}
			{/* The form on the preview takes a finger on its button, so the pressed
			    state shows here the way it does on his phone; the fields are mock
			    fields and never open a keyboard. */}
			<View style={FILL} pointerEvents="auto" testID="screen-form">
				{dressTree(standIn(which, grab ? grab.of(size, _scale) : undefined), look)}
			</View>
		</View>
	)
}


/** Themes, for one of Discord's screens: the twelve, and a way to follow the main page. */
function ScreenThemes({ which, look, dress }: any) {
	return (
		<View>
			<Text style={S.sect}>The twelve</Text>
			<View style={S.card}>
				{THEMES.map((theme, index) => (
					<Row key={theme.id} title={theme.name} value={look.theme === theme.id ? 'Selected' : ''} last={index === THEMES.length - 1} onPress={() => dress({ theme: theme.id })} />
				))}
			</View>
			<Text style={S.sect}>Or the main page's own</Text>
			<View style={S.card}>
				<Row
					title="Follow the main page"
					sub={look.theme ? 'Off. This screen wears a theme of its own.' : 'On. This screen wears the theme of the main page.'}
					value={look.theme ? 'Off' : 'On'}
					onPress={() => dress({ theme: '' })}
					last
				/>
			</View>
		</View>
	)
}

/** Custom, for one of Discord's screens: its own picture, wash and frame-free backdrop. */
function ScreenCustom({ which, look, dress, settings }: any) {
	const theme = themeById(look.theme || settings?.theme)
	return (
		<View>
			<Text style={S.sect}>Background colour</Text>
			<View style={S.cardPad}>
				<Text style={S.label}>A colour for this screen on its own. With no picture it is the backdrop; with one it sits under it and blends over it.</Text>
				<ColourButton label="Background colour" value={look.bg ?? ''} fallback={theme.base} onChange={(bg: string) => dress({ bg })} />
				<SliderRow label="Background strength" value={look.bgStrength ?? 100} read={`screens.${which}.bgStrength`} onChange={(bgStrength: number) => dress({ bgStrength }).screens[which].bgStrength} />
				{look.bg ? (
					<Pressable style={[S.button, { marginTop: 10, marginHorizontal: 0 }]} onPress={() => dress({ bg: '' })}>
						<Text style={S.buttonText}>Use the theme's own colour</Text>
					</Pressable>
				) : null}
			</View>
			<Text style={S.sect}>Background picture</Text>
			<View style={S.card}>
				<PhotoLink value={look.photo} onSet={(link: string) => dress({ photo: link })} onClear={() => dress({ photo: '' })} />
				<SliderRow label="Picture strength" value={look.photoOpacity} read={`screens.${which}.photoOpacity`} onChange={(photoOpacity: number) => dress({ photoOpacity }).screens[which].photoOpacity} />
			</View>
			<Text style={S.sect}>Tint</Text>
			<View style={S.cardPad}>
				<Text style={S.label}>A wash over the picture, so the form sits on the colour you want</Text>
				<Swatches label="Tint" colours={TEXT_COLOURS} value={look.tint} onPick={(tint: string) => dress({ tint })} />
				<SliderRow label="Tint strength" value={look.tintOpacity} read={`screens.${which}.tintOpacity`} onChange={(tintOpacity: number) => dress({ tintOpacity }).screens[which].tintOpacity} />
			</View>
		</View>
	)
}

/** Edit, for one of Discord's screens: every line on it, and the button's shape. */
function ScreenLines({ which, look, dress, line, setLine }: any) {
	const known: string[] = which === 'login' ? LOGIN_LINES : which === 'registerEmail' ? REGISTER_EMAIL_LINES : REGISTER_PHONE_LINES
	// Anything he typed in himself stays on the row, after Discord's own words.
	const extra = Object.keys(look.words ?? {}).filter((word) => !known.includes(word) && word !== SEGMENTS)
	// The Phone / Email selector is a line of its own: the switch he picks with,
	// not the two words inside it.
	// A screen that draws two boxes with the same words gives the second one a
	// numbered name, so he can pick it and style it on its own.
	const rowsHere = FORM[which] ?? FORM.login
	const repeats: string[] = []
	for (const [kind, words] of rowsHere) {
		if (kind !== 'field') continue
		const same = rowsHere.filter(([other, text]) => other === 'field' && text === words).length
		for (let n = 2; n <= same; n += 1) {
			const name = `${words} #${n}`
			if (!repeats.includes(name)) repeats.push(name)
		}
	}
	const lines: string[] = [...known, ...repeats.filter(name => !known.includes(name)), ...extra]

	const fields = (FORM[which] ?? FORM.login).filter(([kind]) => kind === 'field').map(([, words]) => words)
	const entry: any = look.words?.[line] ?? {}
	const button: any = look.buttons?.[line] ?? {}
	// A numbered line is the same kind of line as the one it is numbered from.
	const base = String(line).replace(/ #\d+$/, '')
	const isButton = /^(Log In|Next|Register)$/.test(base)
	const isField = fields.includes(base)
	const isSegments = line === SEGMENTS
	const put = (patch: any) => dress({ words: { ...(look.words ?? {}), [line]: { ...entry, ...patch } } })
	const shape = (patch: any) => dress({ buttons: { ...(look.buttons ?? {}), [line]: { ...button, ...patch } } })
	// Reset puts the line back to exactly what Discord draws: his entry for it goes,
	// and so does any shape he gave the button.
	const reset = () => {
		const words = { ...(look.words ?? {}) }
		delete words[line]
		const buttons = { ...(look.buttons ?? {}) }
		delete buttons[line]
		dress({ words, buttons })
	}
	const box = (patch: any) => put({ box: { ...(entry.box ?? {}), ...patch } })
	return (
		<View>
			<Text style={S.sect}>Discord's lines on this screen</Text>
			<View style={S.cardPad}>
				<View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
					{lines.map((word) => (
						<Chip key={word} label={word === SEGMENTS ? 'Phone / Email switch' : word} on={line === word} onPress={() => setLine(word)} />
					))}
				</View>
				<Text style={S.label}>Tap a line on the phone, or a name here, then set it. The field below holds your words for it.</Text>
				<TextInput
					style={[S.field, { marginTop: 4 }]}
					value={entry.text ?? ''}
					placeholder={line}
					placeholderTextColor="#6f6f76"
					onChangeText={(text: string) => put({ text })}
				/>
				<Text style={[S.label, { marginTop: 12 }]}>Text colour</Text>
				<Swatches label="Text colour" colours={TEXT_COLOURS} value={entry.colour ?? ''} onPick={(colour: string) => put({ colour })} />
				{isField ? (
					<View>
						<Text style={[S.label, { marginTop: 6 }]}>Placeholder colour</Text>
						<Swatches label="Placeholder colour" colours={TEXT_COLOURS} value={entry.placeholderColour ?? ''} onPick={(placeholderColour: string) => put({ placeholderColour })} />
					</View>
				) : null}
			</View>

			<View style={S.card}>
				<SliderRow label="Text size" value={entry.size ?? 14} min={8} max={40} read={`screens.${which}.words.${line}.size`} onChange={(size: number) => put({ size }).screens[which].words[line].size} />
				{/* Size is the whole piece, not only its words: the button and the
				    field shrink and grow with it, which a font size alone never did. */}
				<SliderRow
					label="Size"
					value={Math.round((entry.scale ?? 1) * 100)}
					min={30}
					max={200}
					read={`screens.${which}.words.${line}.scale`}
					onChange={(value: number) => Math.round((put({ scale: value / 100 }).screens[which].words[line].scale ?? 1) * 100)}
				/>
				<SliderRow
					label="Width"
					value={Math.round(entry.w ?? 100)}
					min={10}
					max={100}
					read={`screens.${which}.words.${line}.w`}
					onChange={(w: number) => put({ w }).screens[which].words[line].w}
				/>
				<SliderRow
					label="Text fade"
					value={Math.round((entry.opacity ?? 1) * 100)}
					read={`screens.${which}.words.${line}.opacity`}
					onChange={(value: number) => Math.round((put({ opacity: value / 100 }).screens[which].words[line].opacity ?? 1) * 100)}
				/>
				{isField || isSegments ? (
					<>
						<Text style={[S.label, { marginTop: 6 }]}>Box fill</Text>
						<Swatches label="Box fill" colours={FILL_COLOURS} value={entry.box?.fill ?? ''} onPick={(fill: string) => box({ fill })} />
						<SliderRow label="Box radius" value={entry.box?.radius ?? 6} max={24} read={`screens.${which}.words.${line}.box.radius`} onChange={(radius: number) => box({ radius }).screens[which].words[line].box.radius} />
						{/* The box's own fade: the fill goes see-through and his words stay
						    solid, the same rule as the button's. */}
						<SliderRow
							label="Box opacity"
							value={Math.round((entry.box?.opacity ?? 1) * 100)}
							read={`screens.${which}.words.${line}.box.opacity`}
							onChange={(value: number) => Math.round((box({ opacity: value / 100 }).screens[which].words[line].box.opacity ?? 1) * 100)}
						/>
						<SliderRow label="Height" value={Math.round(entry.h ?? 44)} min={16} max={400} read={`screens.${which}.words.${line}.h`} onChange={(h: number) => put({ h }).screens[which].words[line].h} />
					</>
				) : null}
				<View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4 }}>
					<Pressable style={S.button} onPress={() => put({ x: 0, y: 0 })}>
						<Text style={S.buttonText}>Centre</Text>
					</Pressable>
					<Pressable style={S.button} onPress={() => put({ hidden: !entry.hidden })}>
						<Text style={S.buttonText}>{entry.hidden ? 'Show' : 'Hide'}</Text>
					</Pressable>
					<Pressable style={S.button} onPress={reset}>
						<Text style={S.buttonText}>Reset</Text>
					</Pressable>
				</View>
			</View>

			{isButton ? (
				<View>
					<Text style={S.sect}>The button</Text>
					<View style={S.cardPad}>
						<Swatches label="Button fill" colours={FILL_COLOURS} value={button.fill ?? ''} onPick={(fill: string) => shape({ fill })} />
					</View>
					<View style={S.card}>
						<SliderRow label="Button radius" value={button.radius ?? 6} max={30} read={`screens.${which}.buttons.${line}.radius`} onChange={(radius: number) => shape({ radius }).screens[which].buttons[line].radius} />
						<SliderRow label="Button height" value={button.height ?? 44} min={28} max={70} read={`screens.${which}.buttons.${line}.height`} onChange={(height: number) => shape({ height }).screens[which].buttons[line].height} />
						{/* Every other piece has a fade; the button had none, and the fill is
						    the one thing on this screen he cannot make see-through. */}
						<SliderRow
							label="Button opacity"
							value={Math.round((button.opacity ?? 1) * 100)}
							read={`screens.${which}.buttons.${line}.opacity`}
							onChange={(value: number) => Math.round((shape({ opacity: value / 100 }).screens[which].buttons[line].opacity ?? 1) * 100)}
						/>
					</View>
				</View>
			) : null}
		</View>
	)
}


/** His own pieces on one of Discord's screens: add, choose, size, remove. */
function ScreenPieces({ which, look, dress, piece, setPiece, onRemove }: any) {
	const layout: any = look.layout ?? {}
	const keys = pieces(layout)
	const item: any = layout[piece] ?? null
	const setItem = (patch: any) => dress({ layout: { ...layout, [piece]: { ...item, ...patch } } })
	const add = () => {
		const added = addWidget(layout, 'text')
		dress({ layout: added.layout })
		setPiece(added.key)
	}
	const remove = () => {
		if (!item) return
		onRemove(piece)
	}
	return (
		<View>
			<Text style={S.sect}>Your own pieces on this screen</Text>
			<View style={S.cardPad}>
				<View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
					{keys.map((key) => (
						<Chip key={key} label={nameOf(key, layout[key])} on={piece === key} onPress={() => setPiece(key)} />
					))}
					<Chip label="+ Add" on={false} onPress={add} />
				</View>
				<Text style={S.label}>
					{keys.length ? 'Tap a piece, then drag it on the phone. It stays inside the screen.' : 'Nothing of your own here yet. + Add puts a piece on this screen.'}
				</Text>
				{item ? (
					<View>
						<TextInput style={S.field} value={item.text ?? ''} placeholder="Words" placeholderTextColor="#6f6f76" onChangeText={(text: string) => setItem({ text })} />
						<Text style={[S.label, { marginTop: 12 }]}>Colour</Text>
						<Swatches label="Piece colour" colours={TEXT_COLOURS} value={item.colour ?? ''} onPick={(colour: string) => setItem({ colour })} />
					</View>
				) : null}
			</View>
			{item ? (
				<View style={S.card}>
					<SliderRow label="Size" value={item.size} min={8} max={140} read={`screens.${which}.layout.${piece}.size`} onChange={(size: number) => setItem({ size }).screens[which].layout[piece].size} />
					<SliderRow
						label="Opacity"
						value={Math.round((item.opacity ?? 1) * 100)}
						read={`screens.${which}.layout.${piece}.opacity`}
						onChange={(value: number) => Math.round((setItem({ opacity: value / 100 }).screens[which].layout[piece].opacity ?? 1) * 100)}
					/>
					<SliderRow label="Width" value={Math.round((item.w ?? 0.4) * 100)} read={`screens.${which}.layout.${piece}.w`} onChange={(value: number) => setItem({ w: value / 100 }).screens[which].layout[piece].w} />
					<SliderRow label="Height" value={Math.round(item.h ?? 48)} min={16} max={600} read={`screens.${which}.layout.${piece}.h`} onChange={(h: number) => setItem({ h }).screens[which].layout[piece].h} />
					<SliderRow label="Corner radius" value={item.radius ?? 12} max={100} read={`screens.${which}.layout.${piece}.radius`} onChange={(radius: number) => setItem({ radius }).screens[which].layout[piece].radius} />
					<SliderRow label="Border width" value={item.borderWidth ?? 0} max={8} read={`screens.${which}.layout.${piece}.borderWidth`} onChange={(borderWidth: number) => setItem({ borderWidth }).screens[which].layout[piece].borderWidth} />
					<View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
						<ColourButton label="Border colour" value={item.border ?? ''} fallback="transparent" onChange={(border: string) => setItem({ border })} />
					</View>
					<View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8 }}>
						<Chip label="Text" on={item.kind !== 'image'} onPress={() => setItem({ kind: 'text' })} />
						<Chip label="Image" on={item.kind === 'image'} onPress={() => setItem({ kind: 'image' })} />
					</View>
					<View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
						<Text style={S.label}>Picture</Text>
						<TextInput
							style={S.field}
							value={item.image ?? ''}
							placeholder="Paste an image link"
							placeholderTextColor="#6f6f76"
							autoCapitalize="none"
							onChangeText={(image: string) => setItem(image.trim() ? { image, kind: 'image' } : { image })}
						/>
					</View>
					<View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
						<Pressable style={S.button} onPress={() => setItem({ x: 0.5, y: 0.5 })}>
							<Text style={S.buttonText}>Centre</Text>
						</Pressable>
						<Pressable style={S.button} onPress={() => setItem({ visible: item.visible === false })}>
							<Text style={S.buttonText}>{item.visible === false ? 'Show' : 'Hide'}</Text>
						</Pressable>
						<Pressable style={S.button} onPress={() => setItem({ ...widget('text'), text: item.text, x: item.x, y: item.y })}>
							<Text style={S.buttonText}>Reset</Text>
						</Pressable>
					</View>
					<Row title="Remove this piece" sub="Takes it off this screen only" value="Remove" onPress={remove} last />
				</View>
			) : null}
		</View>
	)
}

/**
 * One of Discord's two screens, on a page of its own.
 *
 * It owns which line is chosen, so a chip below and a finger on the phone choose
 * the same one, and it owns the drag: a line is taken where it is drawn, moved by
 * the finger in the phone's own units, and written to the same two offsets the
 * sliders read. A drag stops at the edge of the form, so no line can be pushed
 * out of the phone.
 */
function ScreenPage({ which, screen, settings, set, go, onBack, savedFlash, onSave, prompt }: any) {
	const look: any = (settings.screens as any)?.[which] ?? DefaultScreenLook
	const dress = (patch: any) => set({ screens: { ...(settings.screens as any), [which]: { ...look, ...patch } } })
	const lines: string[] = which === 'login' ? LOGIN_LINES : which === 'registerEmail' ? REGISTER_EMAIL_LINES : REGISTER_PHONE_LINES
	const [chosen, setChosen] = React.useState('')
	// A numbered line - the second box on the register screen - is a line of its
	// own, and a line he has saved is one too, so the page opens on it.
	const allowed = (name: string) => Boolean(name) && (lines.includes(name) || / #\d+$/.test(name) || Boolean((look.words ?? {})[name]))
	const line = allowed(chosen) ? chosen : lines[0]
	const boxes = React.useRef<Record<string, any>>({})
	const drag = React.useRef<any>(null)
	const [moving, setMoving] = React.useState('')
	// A tap picks a line; a drag moves it. A tap also brings that line's controls
	// up the page, so what he just pressed is what he is now editing.
	const controls = React.useRef<any>(null)
	const tapped = React.useRef(false)
	const editing = screen === 'edit'
	const name = which === 'login' ? 'Log In screen' : which === 'registerEmail' ? 'Register with email' : 'Register with phone number'

	// His own pieces on this screen: the same drag the main page gives them.
	const layout: any = look.layout ?? {}
	const [piece, setPiece] = React.useState('')
	const pieceBoxes = React.useRef<any>({})
	const pieceOrigin = React.useRef({ x: 0, y: 0 })
	const pieceScale = React.useRef(1)
	const win = useWindowDimensions()
	const live = React.useRef<any>(null)
	live.current = { layout, setLayout: (next: any) => dress({ layout: next }), setPiece }
	const pieceHandlers = React.useMemo(() => {
		const make = (key: string) =>
			ReactNative.PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: () => {
					const { layout: now, setPiece: pick } = live.current
					pick(key)
					const item = now[key]
					const drawn = pieceBoxes.current?.[key]
					pieceOrigin.current = drawn
						? { x: drawn.cx / win.width, y: (drawn.cy - drawn.height / 2 + item.size * 0.6) / win.height }
						: { x: item.x, y: item.y }
				},
				onPanResponderMove: (_: any, gesture: any) => {
					const { layout: now, setLayout: move } = live.current
					const scale = pieceScale.current || 1
					const nx = pieceOrigin.current.x + gesture.dx / scale / win.width
					const ny = pieceOrigin.current.y + gesture.dy / scale / win.height
					const spot = placeAt(now[key], key, nx, ny, win.width, win.height, pieceBoxes.current?.[key]?.height)
					move({ ...now, [key]: { ...now[key], ...spot } })
				},
				onPanResponderRelease: () => {},
				onPanResponderTerminate: () => {},
			}).panHandlers
		const map: Record<string, any> = {}
		for (const key of Object.keys(layout)) map[key] = make(key)
		return map
	}, [Object.keys(layout).join(','), which])

	const put = (word: string, patch: any) => dress({ words: { ...(look.words ?? {}), [word]: { ...(look.words?.[word] ?? {}), ...patch } } })

	// One PanResponder per line, the same API the main page's pieces use. The
	// finger moves in the page's pixels; the line is drawn in the phone's, so the
	// distance is divided by the scale the phone is drawn at.
	const liveLines = React.useRef<any>(null)
	liveLines.current = { look, put, size: null, scale: 1 }
	const lineHandlers = React.useMemo(() => {
		const make = (word: string) =>
			ReactNative.PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onStartShouldSetPanResponderCapture: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderTerminationRequest: () => false,
				onPanResponderGrant: () => {
					setChosen(word)
					const entry: any = liveLines.current.look?.words?.[word] ?? {}
					drag.current = { x: entry.x ?? 0, y: entry.y ?? 0 }
					setMoving(word)
					tapped.current = true
				},
				onPanResponderMove: (_: any, gesture: any) => {
					if (Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2) tapped.current = false
					const start = drag.current
					const { size, scale } = liveLines.current
					if (!start || !size) return
					const dx = gesture.dx / (scale || 1)
					const dy = gesture.dy / (scale || 1)
					const box = boxes.current[word]
					// Kept on the phone, never past its edge: the room to the left is
					// how far the piece already sits from the edge, and to the right the
					// rest of the phone. Both axes get the same treatment, so a line that
					// moves up and down moves across as well.
					const edge = 6
					// The box that is measured can be the full-width line while the piece
					// he sees is narrowed by Width, so the room is worked out from the
					// width he set, centred in the box that was measured. Measured full
					// width, a narrowed field had nowhere to go.
					const entry: any = liveLines.current.look?.words?.[word] ?? {}
					const shown = entry.w ? Math.max(20, Math.round((size.width * Math.min(100, Math.max(10, entry.w))) / 100)) : null
					const room = box && box.width < size.width ? box : null
					const left = shown && room ? -(room.x + (room.width - shown) / 2 - edge) : room ? -(room.x - edge) : -(size.width - 80) / 2
					const right = shown && room ? size.width - edge - (room.x + (room.width - shown) / 2) - shown : room ? size.width - edge - room.x - room.width : (size.width - 80) / 2
					const top = room ? -(room.y - edge) : -(size.height - 80) / 2
					const bottom = room ? size.height - edge - room.y - room.height : (size.height - 80) / 2
					const between = (low: number, high: number, value: number) => Math.max(Math.min(low, high), Math.min(Math.max(low, high), value))
					liveLines.current.put(word, {
						x: Math.round(between(left, right, start.x + dx)),
						y: Math.round(between(top, bottom, start.y + dy)),
					})
				},
				onPanResponderRelease: () => {
					setMoving('')
					if (tapped.current) {
						tapped.current = false
						try {
							controls.current?.scrollTo?.({ y: 0, animated: true })
						} catch {
							// A scroll view that is not laid out yet: nothing to bring up.
						}
					}
				},
				onPanResponderTerminate: () => setMoving(''),
			}).panHandlers
		const map: Record<string, any> = {}
		for (const word of lines) map[word] = make(word)
		return map
	}, [which, lines.join('|')])

	const grab = {
		of: (size: { width: number; height: number }, scale: number) => {
			liveLines.current = { look, put, size, scale }
			return {
				props: (word: string) => (editing ? lineHandlers[word] ?? {} : {}),
				measure: (word: string, event: any) => {
					boxes.current[word] = event.nativeEvent.layout
				},
				style: (word: string) => {
					if (!editing || word !== line) return null
					const lit = moving === word
					// A ring only: the piece keeps its own background and colour, held or not.
					return {
						borderWidth: lit ? 2 : 1,
						borderStyle: 'dashed',
						borderColor: lit ? '#3E7BFA' : 'rgba(62,123,250,0.65)',
						borderRadius: 6,
					}
				},
			}
		},
	}

	// Removing one of his own pieces takes it off this screen for good. The two
	// register shapes fall back to the old single register look when a screen has
	// none of its own, so the key is cleared there too: a removed piece can never
	// come back through that fallback.
	const dropPiece = (key: string) => {
		const screens: any = { ...((settings.screens as any) ?? {}) }
		const own: any = { ...(screens[which] ?? look) }
		const next: any = { ...(own.layout ?? {}) }
		delete next[key]
		screens[which] = { ...own, layout: next }
		const older: any = screens.register
		if (older?.layout?.[key]) {
			const was: any = { ...older.layout }
			delete was[key]
			screens.register = { ...older, layout: was }
		}
		set({ screens })
		setPiece('')
	}

	const page = screen === 'themes' ? 'Themes' : screen === 'custom' ? 'Custom' : screen === 'edit' ? 'Edit' : name
	return (
		<View style={S.page}>
			{prompt ?? null}
			<Header
				title={page}
				sub={
					screen === 'preview'
						? `${savedFlash ? 'Saved · ' : ''}Discord's own ${which === 'login' ? 'Log In' : which === 'registerEmail' ? 'Register, with email' : 'Register, with phone'}`
						: name
				}
				onBack={screen === 'preview' ? onBack : () => go('preview')}
				onGear={onBack}
				action={screen === 'preview' ? undefined : 'Save'}
				onAction={() => onSave()}
			/>

			<PhoneFrame>
				{(scale: number, size: { width: number; height: number }) => {
					pieceScale.current = scale
					return (
						<View style={{ width: size.width, height: size.height }}>
							{screenPreview(which, settings, look, grab)(scale, size)}
							{Object.keys(layout).length || editing ? (
								<View style={FILL} pointerEvents="box-none" testID="screen-pieces">
									<LookScreen
										bare
										theme={themeById(look.theme || settings.theme)}
										settings={{ ...settings, layout }}
										onLogin={() => {}}
										onRegister={() => {}}
										frame={size}
										editing={
											editing
												? {
														selected: piece,
														handlers: pieceHandlers,
														sink: (found: any) => {
															pieceBoxes.current = found
														},
														onFit: () => {},
													}
												: undefined
										}
									/>
								</View>
							) : null}
						</View>
					)
				}}
			</PhoneFrame>

			{screen === 'preview' ? (
				<Text style={S.standIn}>
					This is {name} with your look on it. The form is drawn here in Discord's own order so every change shows at once; on the phone your look goes onto Discord's real form.
				</Text>
			) : (
				<ScrollView
					ref={(node: any) => {
						controls.current = node
					}}
					style={{ maxHeight: 300 }}
					contentContainerStyle={{ paddingBottom: 28 }}
				>
					{screen === 'themes' ? <ScreenThemes which={which} look={look} dress={dress} /> : null}
					{screen === 'custom' ? <ScreenCustom which={which} look={look} dress={dress} settings={settings} /> : null}
					{screen === 'edit' ? <ScreenPieces which={which} look={look} dress={dress} piece={piece} setPiece={setPiece} onRemove={dropPiece} /> : null}
					{screen === 'edit' ? <ScreenLines which={which} look={look} dress={dress} line={line} setLine={setChosen} /> : null}
				</ScrollView>
			)}

			<TabBar at={screen} go={go} />
		</View>
	)
}


/**
 * The bottom bar: three entries, the same three on every screen - the one he is
 * editing is chosen in Settings, not here.
 */
function TabBar({ at, go }: any) {
	const tab = (label: string, to: string) => (
		<Pressable key={to} style={S.tab} onPress={() => go(to)}>
			<Text style={[S.tabText, at === to && S.tabTextOn]}>{label}</Text>
		</Pressable>
	)
	return (
		<View style={S.tabBar}>
			{tab('Themes', 'themes')}
			{tab('Custom', 'custom')}
			{tab('Edit', 'edit')}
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
	// Which of the three the whole plugin is editing, and the page within it.
	const [where, setWhere] = React.useState<'main' | 'login' | 'registerEmail' | 'registerPhone'>('main')
	// The chooser is the first thing he sees, every time the settings open.
	const [screen, setScreen] = React.useState<'preview' | 'choose' | 'themes' | 'custom' | 'edit'>('choose')
	const [piece, setPiece] = React.useState<Piece>('heading')
	// True for the moment between pressing Save and changing anything again, so
	// the preview can say the change is kept.
	const [savedFlash, setSavedFlash] = React.useState(false)
	// What is saved: the copy a page falls back to when he leaves it without
	// pressing Save. Everything he touches goes into the working copy at once, so
	// the preview follows his finger; Save makes the working copy the saved one,
	// and leaving without Save puts the saved one back.
	const [committed, setCommitted] = React.useState<Settings>(() => readSettings(saved))
	const [dirty, setDirty] = React.useState(false)
	const [asking, setAsking] = React.useState<any>(null)

	const set = (patch: Partial<Settings>) => {
		setSavedFlash(false)
		setDirty(true)
		const next = { ...settings, ...patch }
		setLocal(next)
		api?.jsonStorage?.set?.(next)
		lastSettings.current = next
		// The screen Discord is drawing reads the saved settings on its next draw;
		// this makes that draw happen now, so a removed piece is gone at once.
		redraw()
		return next
	}
	// Save keeps the page: what he changed on it becomes the saved settings, and
	// the page he lands on says so. Leaving without Save asks first and then puts
	// the saved settings back, so nothing is half-applied.
	const save = (to: any) => {
		const next = { ...settings }
		api?.jsonStorage?.set?.(next)
		setCommitted(next)
		setDirty(false)
		setAsking(null)
		setSavedFlash(true)
		setScreen(to)
	}
	const leave = (to: any) => {
		const back = committed
		setLocal(back)
		api?.jsonStorage?.set?.(back)
		setDirty(false)
		setAsking(null)
		redraw()
		setScreen(to)
	}
	// Every way out of a page goes through here: with unsaved changes it asks.
	const goSafely = (to: any) => {
		if (dirty) {
			setAsking(to)
			return
		}
		setScreen(to)
	}
	const leavePrompt = () => (
		<View style={S.askWrap}>
			<View style={S.askCard}>
				<Text style={S.askTitle}>Leave without saving?</Text>
				<Text style={S.askSub}>What you changed on this page is not saved yet. Leave, and the screen goes back to what you saved last.</Text>
				<Pressable style={S.askPrimary} onPress={() => leave(asking)} accessibilityLabel="Leave without saving">
					<Text style={S.askPrimaryText}>Leave without saving</Text>
				</Pressable>
				<Pressable style={S.askSecond} onPress={() => setAsking(null)} accessibilityLabel="Keep editing">
					<Text style={S.askSecondText}>Keep editing</Text>
				</Pressable>
			</View>
		</View>
	)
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

	if (where === 'main' && screen === 'themes') {
		return (
			<View style={S.page}>
			{asking ? leavePrompt() : null}
				<Header title="Themes" sub="Main page" onBack={() => goSafely('preview')} onGear={() => goSafely('choose')} action="Save" onAction={() => save('preview')} />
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

	if (where === 'main' && screen === 'custom') {
		const radius = settings.layout.register.radius ?? 14
		const shape = SHAPES.find(([, r]) => r === radius)?.[0] ?? 'Rounded'
		return (
			<View style={S.page}>
			{asking ? leavePrompt() : null}
				<Header title="Custom theme" sub="Main page" onBack={() => goSafely('preview')} onGear={() => goSafely('choose')} action="Save" onAction={() => save('preview')} />
				<PhoneFrame>{preview}</PhoneFrame>
				<ScrollView style={{ maxHeight: 330 }} contentContainerStyle={S.body}>
					<Text style={S.sect}>Look</Text>
					<View style={S.card}>
						<SliderRow label="Strength" value={settings.strength} read="strength" onChange={(strength: number) => set({ strength }).strength} />
						<SliderRow label="Brightness" value={settings.brightness} read="brightness" onChange={(brightness: number) => set({ brightness }).brightness} />
						<SliderRow label="Darkness" value={settings.darkness} read="darkness" onChange={(darkness: number) => set({ darkness }).darkness} />
						<SliderRow label="Grain" value={settings.grain} read="grain" onChange={(grain: number) => set({ grain }).grain} />
						<SliderRow label="Vignette" value={settings.vignette} read="vignette" onChange={(vignette: number) => set({ vignette }).vignette} />
					</View>
					<Text style={[S.label, { marginLeft: 12, marginTop: -2 }]}>These five shade every backdrop, the two Discord screens included.</Text>

					<Text style={S.sect}>Background colour</Text>
					<View style={S.cardPad}>
						<Text style={S.label}>The welcome screen's own colour. Each screen keeps its own.</Text>
						<ColourButton label="Background colour" value={settings.bg ?? ''} fallback={themeById(settings.theme).base} onChange={(bg: string) => set({ bg })} />
						<SliderRow label="Background strength" value={settings.bgStrength ?? 100} read="bgStrength" onChange={(bgStrength: number) => set({ bgStrength }).bgStrength} />
						{settings.bg ? (
							<Pressable style={[S.button, { marginTop: 10, marginHorizontal: 0 }]} onPress={() => set({ bg: '' })}>
								<Text style={S.buttonText}>Use the theme's own colour</Text>
							</Pressable>
						) : null}
					</View>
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

	if (where === 'main' && screen === 'edit') {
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
				onDone={() => save('preview')}
				onGear={() => goSafely('choose')}
				prompt={asking ? leavePrompt() : null}
			/>
		)
	}

	// ---- Settings: what do you want to edit? --------------------------------
	if (screen === 'choose') {
		const pick = (to: 'main' | 'login' | 'registerEmail' | 'registerPhone') => {
			setWhere(to)
			setScreen('preview')
		}
		return (
			<View style={S.page}>
			{asking ? leavePrompt() : null}
				<Header title="Settings" onBack={() => goSafely('preview')} action="Save" onAction={() => save('preview')} />
				<ScrollView contentContainerStyle={S.body}>
					<Text style={S.sect}>What do you want to edit?</Text>
					<View style={S.card}>
						<Row title="Main page" sub="The welcome screen the plugin draws itself" onPress={() => pick('main')} />
						<Row title="Log In screen" sub="Discord's own Log In, behind its form" onPress={() => pick('login')} />
						<Row title="Register with email" sub="Discord's own Register, the email shape" onPress={() => pick('registerEmail')} />
						<Row title="Register with phone number" sub="Discord's own Register, the phone shape" onPress={() => pick('registerPhone')} last />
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

	// ---- Discord's own two screens: the same three tabs as the main page -----
	if (where !== 'main') {
		return (
			<ScreenPage
				which={where}
				screen={screen}
				settings={settings}
				set={set}
				go={goSafely}
				onBack={() => goSafely('choose')}
				savedFlash={savedFlash}
				onSave={() => save('preview')}
				prompt={asking ? leavePrompt() : null}
			/>
		)
	}

	// ---- preview: the home screen -------------------------------------------
	return (
		<View style={S.page}>
			{asking ? leavePrompt() : null}
			<Header title={themeById(settings.theme).name} sub={savedFlash ? 'Saved · Main page' : 'Main page'} onGear={() => setScreen('choose')} />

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

			<TabBar at={screen} go={setScreen} />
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

function EditScreen({ settings, set, setItem, piece, setPiece, onAdd, onDelete, onDone, onGear, prompt }: any) {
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
	const mine = piece === 'login' ? 'login' : 'register'
	const item: Item = settings.layout[piece] ?? settings.layout.heading
	const isText = isTextKind(item.kind)
	const isButton = item.kind === 'button'
	const hasPicture = item.kind === 'image' || item.kind === 'logo' || isWidget(piece)

	return (
		<View style={S.page}>
			{prompt ?? null}
			<Header title="Edit" sub="Main page" onBack={onDone} onGear={onGear} action="Save" onAction={onDone} />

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


				{fit < 0.985 ? (
					<Text style={{ color: C.muted, fontSize: 12, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 2 }}>
						Drawn at {Math.round(fit * 100)}% so it all fits the phone
					</Text>
				) : null}

				<ScrollView style={{ maxHeight: 220 }} contentContainerStyle={{ paddingBottom: 18 }}>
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
						<Pressable style={S.button} onPress={() => setItem(piece, { ...widget(item.kind ?? 'text'), text: item.text, image: item.image, x: item.x, y: item.y })}>
							<Text style={S.buttonText}>Reset</Text>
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
