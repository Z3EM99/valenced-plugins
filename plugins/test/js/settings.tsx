/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Layout B, the shape that was approved: one grouped card for the bubble, then a
 * Where card, then Copy log. The preview at the top reads the signed-in account
 * from the client at runtime - whoever installs the plugin sees their own name
 * and avatar there - and the other side is the stock Discord avatar with a
 * generic name, never a real person's.
 */

import {
	Image,
	Modal,
	PanResponder,
	Pressable,
	React,
	ScrollView,
	Stores,
	StyleSheet,
	styles,
	Switch,
	Text,
	TextInput,
	View,
	Design,
	missingRuntime,
} from './runtime'
import { borderColourFor, normaliseHex, radiusPx, withTransparency } from './bubble'
import {
	GRADIENT_STEPS,
	PRESETS,
	type Preset,
	firstStop,
	gradientStops,
	mixStops,
	STYLE_PRESETS,
	patternShapes,
	presetById,
	presetsIn,
} from './presets'
import { countryMatches, countryOf } from './flags'
import type { Country } from './flags'
import { checkPicture, pictureProblem } from './picture'
import { bubbleColourOf, customStops, gradientOn, paddingYDp } from './style'
import { copyLog, log, once } from './log'
import { logStatus, pushCost, pushStyle, resetPushCost } from './native'
import { DEFAULTS, settings, update } from './store'
import type { Chats, Mode, Settings, Side, Width } from './store'
import { WHEEL_URI } from './wheel'

const C = {
	page: '#000000',
	card: '#16171A',
	line: '#26282D',
	text: '#F2F3F5',
	muted: '#8A8D93',
	pill: 'rgba(255,255,255,0.05)',
	pillOn: '#3A3D44',
	accent: '#5865F2',
	track: '#2B2D33',
}

const SWATCHES = [
	'#7C5CFF',
	'#2B7FFF',
	'#23A55A',
	'#EB459E',
	'#F0B232',
	'#ED4245',
	'#57F287',
	'#FFFFFF',
]

/* ---------------------------------------------------------------- pieces --- */

/**
 * Whether the jar draws a picture inside the pill.
 *
 * 0.17.0 reads imageUrl and paints it with a BitmapShader, so the field is on:
 * the link goes to the jar in the style and the preview draws the same picture
 * clipped inside the same pill. The colour stays underneath, so a link that
 * will not load leaves a bubble rather than a bare line of text.
 */
const PICTURE_SUPPORTED = true

/**
 * Whether the two "messages without text" switches are on the screen.
 *
 * They are only true switches once the jar reads mediaImages and mediaStickers and
 * can dress a row that has no text in it - a sticker, a picture, a message that is
 * nothing but emoji. The jar beside this build (0.36.0) does neither: its dex has no
 * sticker, emoji or attachment string at all, it parses neither key, and it only
 * dresses a MessageContentView, which a media row does not have. So this is false,
 * because a switch that changes nothing is the one thing he does not accept. Flip it
 * the moment a jar takes the two keys; the rows, their storage and their harness
 * checks are all here and already tested.
 */
const MEDIA_SWITCHES_SUPPORTED = false

function Section({ label }: { label: string }) {
	return React.createElement(
		Text,
		{ style: st.section },
		label,
	)
}

function Card({
	children,
	onLayout,
}: {
	children: any
	onLayout?: (event: any) => void
}) {
	return React.createElement(
		View,
		onLayout ? { style: st.card, onLayout } : { style: st.card },
		children,
	)
}

function Row({ label, children, first }: { label: string; children?: any; first?: boolean }) {
	return React.createElement(
		View,
		{ style: [st.row, first ? st.rowFirst : null] },
		React.createElement(Text, { style: st.label }, label),
		React.createElement(View, { style: st.rowRight }, children),
	)
}

function Segmented<T extends string>({
	options,
	value,
	onChange,
	fill,
}: {
	options: { key: T; label: string }[]
	value: T
	onChange: (next: T) => void
	/** Spans the width, each cell half of it, the way his screenshot shows it. */
	fill?: boolean
}) {
	return React.createElement(
		View,
		{ style: fill ? [st.seg, st.segFill] : st.seg },
		...options.map(option =>
			React.createElement(
				Pressable,
				{
					key: option.key,
					onPress: () => onChange(option.key),
					style: [
						st.segCell,
						fill ? st.segCellFill : null,
						option.key === value ? st.segCellOn : null,
					],
				},
				React.createElement(
					Text,
					{ style: [st.segText, option.key === value ? st.segTextOn : null] },
					option.label,
				),
			),
		),
	)
}

/**
 * The two sides a bubble can sit on.
 *
 * The cells sit on the screen the way the words do: Left is the left-hand cell and
 * Right the right-hand one, so the control reads as the place the bubble goes.
 */
const SIDES = [
	{ key: 'left' as const, label: 'Left' },
	{ key: 'right' as const, label: 'Right' },
]

/** The three ways to choose which chats get a bubble. */
const SCOPES = [
	{ key: 'dms' as const, label: 'DMs only' },
	{ key: 'servers' as const, label: 'Servers only' },
	{ key: 'both' as const, label: 'Both' },
]

/**
 * How long after the last value the slider is treated as finished.
 *
 * A client slider that reports `onSlidingComplete` ends the gesture itself; one that
 * only reports values would otherwise never end it, and the jar would not hear the new
 * value until he touched something else.
 */
const RELEASE_MS = 220

/**
 * One slider, drawn by the client's own component.
 *
 * Transparent Chat - his own plugin - is smooth on his phone because its sliders are
 * `design.Design.Slider`: the track is a native view, the finger never leaves the UI
 * thread, and only the values come back across the bridge. This one was a PanResponder
 * on a plain view, so every step of a drag was a JS callback, a state write and a
 * re-render, and on his phone a drag measured 355 ms a step with the tree taking 81 ms
 * of it. So the client's slider does the dragging now, and this component only keeps
 * the label, the number and the two ends of the gesture.
 *
 * A client without that component still gets the old slider: it is kept whole below,
 * because a settings screen with a dead row is worse than a slow one.
 */
function Slider({
	label,
	value,
	max,
	onChange,
	onRelease,
	trailing,
}: {
	label: string
	value: number
	max: number
	onChange: (next: number) => void
	/** The gesture ended: the moment to hand the value to the jar, once. */
	onRelease?: () => void
	trailing?: any
}) {
	const real = (Design as any)?.Slider
	const waiting = React.useRef<any>(null)

	const clear = React.useCallback(() => {
		if (waiting.current) {
			clearTimeout(waiting.current)
			waiting.current = null
		}
	}, [])

	// Every value the client reports: the preview follows at once, and the jar hears
	// the value once, when the gesture is over.
	const move = React.useCallback(
		(next: number) => {
			const number = Math.round(Number(next))
			if (!Number.isFinite(number)) return
			onChange(Math.max(0, Math.min(max, number)))
			clear()
			waiting.current = setTimeout(() => {
				waiting.current = null
				onRelease?.()
			}, RELEASE_MS)
		},
		[max, onChange, onRelease, clear],
	)

	const done = React.useCallback(() => {
		clear()
		onRelease?.()
	}, [clear, onRelease])

	React.useEffect(() => clear, [clear])

	const head = React.createElement(
		View,
		{ style: st.miniHead },
		React.createElement(Text, { style: st.label }, label),
		React.createElement(
			View,
			{ style: st.miniRight },
			React.createElement(Text, { style: st.value }, String(value)),
			trailing ?? null,
		),
	)

	if (typeof real === 'function' || (real && typeof real === 'object')) {
		// Both prop spellings the client has shipped under, the way Transparent Chat
		// passes them: whichever one this build reads, it gets the value.
		return React.createElement(
			View,
			{ style: st.mini },
			head,
			React.createElement(real, {
				value,
				step: 1,
				minimumValue: 0,
				maximumValue: max,
				minValue: 0,
				maxValue: max,
				onValueChange: move,
				onChange: move,
				onSlidingComplete: done,
				accessibilityLabel: label,
			}),
		)
	}

	// The old slider, for a client with no design system slider in it.
	const widthRef = React.useRef(0)
	const measure = React.useCallback((event: any) => {
		const next = event?.nativeEvent?.layout?.width
		if (typeof next === 'number' && next > 0) widthRef.current = next
	}, [])
	const commit = React.useCallback(
		(x: number) => {
			const usable = widthRef.current
			if (usable <= 0) return
			const ratio = Math.min(1, Math.max(0, x / usable))
			move(Math.round(ratio * max))
		},
		[max, move],
	)
	const responder = React.useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: (event: any) => commit(event.nativeEvent.locationX),
				onPanResponderMove: (event: any) => commit(event.nativeEvent.locationX),
				onPanResponderRelease: done,
				onPanResponderTerminate: done,
			}),
		[commit, done],
	)
	const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0

	return React.createElement(
		View,
		{ style: st.mini },
		head,
		React.createElement(
			View,
			{ style: st.track, onLayout: measure, ...responder.panHandlers },
			React.createElement(View, { style: [st.fill, { width: `${pct}%` }] }),
			React.createElement(View, { style: [st.thumb, { left: `${pct}%` }] }),
		),
	)
}

/** The wheel's size in dp. Fixed, so it is never measured and never redrawn. */
const WHEEL_SIZE = 260

/** The colour under a finger on the wheel of a given size. */
function wheelAt(size: number, x: number, y: number): string {
	const radius = size / 2
	const dx = x - radius
	const dy = y - radius
	const distance = Math.min(1, Math.sqrt(dx * dx + dy * dy) / radius)
	let angle = (Math.atan2(dy, dx) * 180) / Math.PI
	if (angle < 0) angle += 360
	return hslToHex(angle, distance, 60)
}

function ColourWheel({
	visible,
	colour,
	which,
	onEnd,
	onPreview,
	onPick,
	onClose,
}: {
	visible: boolean
	colour: string
	/** Which colour the wheel is on: the fill's two ends, or the border. */
	which: 'colour' | 'colourB' | 'border'
	/** The other end was chosen in the sheet. */
	onEnd: (which: 'colour' | 'colourB') => void
	/** A colour under the finger while it is down: the preview only, no push. */
	onPreview: (hex: string) => void
	/** The colour he settled on: a tap on the wheel, a lift, or a quick swatch. */
	onPick: (hex: string) => void
	onClose: () => void
}) {
	// A fixed size, chosen here rather than measured by layout: the wheel is a picture
	// of a colour circle, and asking the screen how wide it ended up is another
	// layout pass writing state for nothing.
	const size = WHEEL_SIZE

	// The last colour the finger was over, so lifting it lands on that colour.
	const under = React.useRef('')

	const read = (x: number, y: number) => wheelAt(size, x, y)

	const preview = (x: number, y: number) => {
		const hex = read(x, y)
		under.current = hex
		onPreview(hex)
	}

	const responder = React.useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: (event: any) =>
					preview(event.nativeEvent.locationX, event.nativeEvent.locationY),
				onPanResponderMove: (event: any) =>
					preview(event.nativeEvent.locationX, event.nativeEvent.locationY),
				// One push per wheel gesture, on the colour he stopped on.
				onPanResponderRelease: () => {
					if (under.current) onPick(under.current)
				},
				onPanResponderTerminate: () => {
					if (under.current) onPick(under.current)
				},
			}),
		[size, onPreview, onPick],
	)

	if (!Modal) return null

	return React.createElement(
		Modal,
		{ visible, transparent: true, animationType: 'fade', onRequestClose: onClose },
		React.createElement(
			Pressable,
			{ style: st.backdrop, onPress: onClose },
			React.createElement(
				Pressable,
				{ style: st.sheet, onPress: () => {} },
				React.createElement(
					Text,
					{ style: st.sheetTitle },
					which === 'border' ? 'Border colour' : 'Bubble colour',
				),
				// From and To, for the two ends of a blend. A border has one colour, so it
				// has no switch.
				which === 'border'
					? null
					: React.createElement(Segmented, {
							options: [
								{ key: 'colour' as const, label: 'From' },
								{ key: 'colourB' as const, label: 'To' },
							],
							value: which === 'colourB' ? ('colourB' as const) : ('colour' as const),
							onChange: onEnd,
						}),
				React.createElement(
					View,
					{
						style: { width: size, height: size, alignSelf: 'center' },
						...responder.panHandlers,
					},
					React.createElement(Image, {
						source: { uri: WHEEL_URI },
						style: { width: size, height: size, borderRadius: size / 2 },
					}),
				),
				React.createElement(
					View,
					{ style: st.sheetRow },
					React.createElement(View, {
						style: [st.swatch, { backgroundColor: colour }],
					}),
					React.createElement(Text, { style: st.sheetHex }, colour.toUpperCase()),
					React.createElement(
						Pressable,
						{ style: st.done, onPress: onClose },
						React.createElement(Text, { style: st.doneText }, 'Done'),
					),
				),
				React.createElement(
					View,
					{ style: st.quickRow },
					...SWATCHES.map(hex =>
						React.createElement(Pressable, {
							key: hex,
							onPress: () => onPick(hex),
							style: [st.swatch, { backgroundColor: hex }],
						}),
					),
				),
			),
		),
	)
}

function hslToHex(h: number, s: number, l: number): string {
	const sat = Math.min(1, Math.max(0, s))
	const light = Math.min(1, Math.max(0, l / 100))
	const c = (1 - Math.abs(2 * light - 1)) * sat
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
	const m = light - c / 2
	let r = 0
	let g = 0
	let b = 0
	if (h < 60) [r, g, b] = [c, x, 0]
	else if (h < 120) [r, g, b] = [x, c, 0]
	else if (h < 180) [r, g, b] = [0, c, x]
	else if (h < 240) [r, g, b] = [0, x, c]
	else if (h < 300) [r, g, b] = [x, 0, c]
	else [r, g, b] = [c, 0, x]
	const to = (v: number) =>
		Math.round((v + m) * 255)
			.toString(16)
			.padStart(2, '0')
			.toUpperCase()
	return `#${to(r)}${to(g)}${to(b)}`
}

/* -------------------------------------------------------------- preview --- */

function stockAvatar(size: number) {
	return React.createElement(
		View,
		{ style: [st.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: '#4B4D54' }] },
		React.createElement(View, {
			style: {
				width: size * 0.34,
				height: size * 0.34,
				borderRadius: size * 0.17,
				backgroundColor: '#D9DADC',
				marginTop: size * 0.2,
			},
		}),
		React.createElement(View, {
			style: {
				width: size * 0.58,
				height: size * 0.26,
				borderTopLeftRadius: size * 0.29,
				borderTopRightRadius: size * 0.29,
				backgroundColor: '#D9DADC',
				marginTop: size * 0.05,
			},
		}),
	)
}

let account: { name: string; avatar: string | null } | null = null

function localAccount(): { name: string; avatar: string | null } {
	if (account) return account
	try {
		const user = Stores.UserStore?.getCurrentUser?.()
		const name =
			user?.globalName ?? user?.global_name ?? user?.username ?? 'You'
		const hash = user?.avatar
		const id = user?.id
		const avatar =
			hash && id
				? `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=64`
				: null
		account = { name: String(name), avatar }
		return account
	} catch {
		return { name: 'You', avatar: null }
	}
}

/**
 * One style as a swatch, drawn the way the preview draws a bubble.
 *
 * A swatch has to show the style itself: a gradient as one continuous ramp, and the
 * pattern with its accent over it. It used to draw two flat halves - the first stop
 * and the last, with a hard edge down the middle - and no pattern at all, so every
 * gradient style and every drawn style was a picture of something he does not get.
 *
 * React Native has no gradient view, so the ramp is strips, one per step of the same
 * interpolation the preview uses. Sixteen across forty dp is a step every 2.5 dp,
 * which reads as a smooth ramp at this size instead of the bands twelve leave.
 */
const SWATCH_STEPS = 16

/** The pattern is drawn for a whole pill; a swatch is 40 dp, so its shapes shrink. */
const SWATCH_SCALE = 0.7

/**
 * A gradient, drawn as overlapping bands.
 *
 * React Native has no gradient view, so a ramp is a run of bands. As flex children
 * they do not tile: each child's width is rounded on its own, and at a fractional
 * width the rounding leaves the card's background showing through as a 1px line at
 * every boundary. So each band is pinned to its own left edge and runs all the way to
 * the right edge, and every later band paints over the tail of the one before it. The
 * only edge left is a band over another band, which is a colour step of one band's
 * width and never a gap.
 */
function GradientFill({
	stops,
	steps,
	transparency,
}: {
	stops: string[]
	steps: number
	/** The pill's transparency, applied to each band after it is mixed. */
	transparency?: number
}) {
	return React.createElement(
		View,
		{ style: st.gradientFill },
		Array.from({ length: steps }, (_, index) => {
			const colour = mixStops(stops, index / Math.max(1, steps - 1))
			return React.createElement(View, {
				key: `band-${index}`,
				style: {
					position: 'absolute',
					top: 0,
					bottom: 0,
					left: `${(index * 100) / steps}%`,
					right: 0,
					backgroundColor:
						transparency === undefined ? colour : withTransparency(colour, transparency),
				},
			})
		}),
	)
}

function StyleSwatch({ preset }: { preset: Preset }) {
	const stops = gradientStops(preset)
	const shapes = patternShapes(preset.pattern)
	const accent = preset.accent ?? '#FFFFFF'

	const fill =
		stops.length > 0
			? React.createElement(GradientFill, { stops, steps: SWATCH_STEPS })
			: React.createElement(View, {
					style: [st.swatchFlat, { backgroundColor: preset.stops[0] }],
				})

	const pattern =
		shapes.length > 0
			? React.createElement(
					View,
					{ style: st.swatchPattern },
					shapes.map((shape, index) => {
						const width = Math.max(3, Math.round(shape.w * SWATCH_SCALE))
						const height = Math.max(3, Math.round(shape.h * SWATCH_SCALE))
						return React.createElement(View, {
							key: `shape-${index}`,
							style: {
								position: 'absolute',
								left: `${Math.round(shape.x * 100)}%`,
								top: `${Math.round(shape.y * 100)}%`,
								width,
								height,
								borderRadius: shape.ring ? width / 2 : 2,
								borderWidth: shape.ring ? 1.5 : 0,
								borderColor: accent,
								backgroundColor: shape.ring ? 'transparent' : accent,
								transform: [{ rotate: `${shape.rotate}deg` }],
							},
						})
					}),
				)
			: null

	return React.createElement(View, { style: st.presetSwatch }, fill, pattern)
}

/**
 * The swatch element for a style, made once and kept.
 *
 * This is what keeps a slider smooth. The screen redraws on every step of a drag, and
 * before this each redraw rebuilt all forty-four swatches - a ramp of sixteen views
 * each, plus the pattern's shapes - for a gesture that changed none of them. Handing
 * React the same element object again means it does not walk that subtree at all; only
 * the selection ring, which is a separate element, changes when he picks a style.
 */
const swatchElements = new Map<string, any>()

function swatchFor(preset: Preset) {
	const kept = swatchElements.get(preset.id)
	if (kept) return kept
	const element = React.createElement(StyleSwatch, { preset })
	swatchElements.set(preset.id, element)
	return element
}

/** The size the preview draws a message in, which is what a pattern is scaled to. */
const PREVIEW_TEXT_SIZE = 11.5

/** The dp the pattern's shapes were drawn against, before the jar scaled them. */
const PATTERN_UNIT = 44

/** The alpha the jar paints a pattern at, out of 255. */
const PATTERN_ALPHA = 110

/**
 * The unit a pattern is drawn at: the jar's rule, so the preview shows what a message
 * shows. No taller than the bubble, no more than 1.6 times the text, and never more
 * than 24 dp - the jar used to use min(height, 44dp), which let the shapes grow to the
 * height of a tall bubble and dwarf the words.
 */
function patternUnit(pillHeight: number): number {
	return Math.min(pillHeight, PREVIEW_TEXT_SIZE * 1.6, 24)
}

function BubblePreview({ current }: { current: Settings }) {
	const me = localAccount()
	// The avatar always stays outside the pill, which is what the jar draws.
	// A bubble is always drawn now, so the preview always shows one.
	const on = true
	const preset = presetById(current.preset)
	// His own two colours, when he set a second one; a style's stops otherwise.
	const stops = customStops(current) ?? gradientStops(preset)
	// The drawn styles: our own shapes over the colour, painted with plain views.
	const shapes = patternShapes(preset?.pattern)
	// Sized by the jar's rule, at the jar's alpha, so the preview is the bubble.
	const unit = patternUnit(PREVIEW_TEXT_SIZE * 1.4 + 2 * paddingYDp(current.padding))
	const shapeScale = unit / PATTERN_UNIT
	const accent = withTransparency(
		preset?.accent ?? '#FFFFFF',
		100 - Math.round((PATTERN_ALPHA / 255) * 100),
	)

	// A picture he gave, drawn inside the pill instead of the colour. If it will not
	// load, the colour stays: a broken link must never leave a message with no bubble.
	const picture = typeof current.imageUrl === 'string' ? current.imageUrl.trim() : ''
	const [brokenPicture, setBrokenPicture] = React.useState('')
	const showPicture = picture.length > 0 && brokenPicture !== picture

	const bubble = (fill: string, border: string, children: any) =>
		React.createElement(
			View,
			{
				style: {
					overflow: 'hidden',
					// A picture is the fill, not a layer over the colour: with a picture
					// showing, the colour is not painted at all, so the transparency fades
					// the picture onto the chat behind it instead of onto a blue pill.
					// The colour is still the fallback for a link that will not load.
					backgroundColor:
						on && !showPicture ? withTransparency(fill, current.fill) : 'transparent',
					borderColor:
						on && current.borderWidth > 0
							? withTransparency(current.borderColour, current.border)
							: 'transparent',
					borderWidth: on ? current.borderWidth : 0,
					borderRadius: radiusPx(current.radius),
					paddingHorizontal: on ? current.padding : 0,
					// The same number the style sends the jar, so the pill he sees here is
					// the pill his phone draws.
					paddingVertical: on ? paddingYDp(current.padding) : 0,
					// The jar has no width setting: it folds the pill around the text.
					// The preview does the same, whatever an old storage says, so the
					// two never disagree about the shape he is looking at.
					alignSelf: 'flex-start',
					maxWidth: '100%',
					marginTop: 2,
					flexDirection: 'row',
					alignItems: 'center',
					gap: 6,
				},
			},
			showPicture
				? (gesture.pictures += 1) &&
					React.createElement(Image, {
						key: 'picture',
						// The same object for the same link, so a drag does not hand the image
						// view a new source thirty times, and no fade: Android fades every new
						// image in over 300 ms, which on a drag is a flash per step.
						source: pictureSource(picture),
						fadeDuration: 0,
						resizeMode: 'cover',
						// The picture is the fill, so it takes the fill's transparency the way a
						// colour does: at 100 the pill is gone, and the picture with it.
						style: [
							st.bubblePicture,
							{
								borderRadius: radiusPx(current.radius),
								opacity: 1 - Math.min(100, Math.max(0, current.fill)) / 100,
							},
						],
						onError: () => setBrokenPicture(picture),
					})
				: null,
			null,
			// The fill layers: the gradient and the drawn style, faded as one.
			//
			// The bands overlap on purpose, so that no card background can show between
			// two of them at a fractional edge. Overlapping translucent bands composite:
			// twenty-four at 17% opacity come out at 99%, which is why a gradient pill
			// looked solid at a transparency of 83. The bands are opaque now and the
			// whole layer carries the transparency once.
			//
			// A picture is the fill, so the style's layers are not drawn over it: they
			// are what hid the picture before Set took the style off.
			// The fill layers: the gradient and the drawn style, faded as one.
			//
			// The bands overlap on purpose, so that no card background can show between
			// two of them at a fractional edge. Overlapping translucent bands composite:
			// twenty-four of them at 17% opacity come out at 99%, which is why a gradient
			// pill looked solid at a transparency of 83. The bands are opaque now and the
			// whole layer carries the transparency once.
			//
			// A picture is the fill, so the style's layers are not drawn over it: they
			// are what hid the picture before Set took the style off.
			(stops.length > 0 || shapes.length > 0) && !showPicture
				? [
						React.createElement(
							View,
							{
								key: 'fill-layers',
								style: [
									st.fillLayers,
									{ opacity: 1 - Math.min(100, Math.max(0, current.fill)) / 100 },
								],
							},
							stops.length > 0
								? React.createElement(GradientFill, {
										key: 'gradient',
										stops,
										steps: GRADIENT_STEPS,
									})
								: null,
							shapes.length > 0
								? React.createElement(
										View,
										{ key: 'pattern', style: st.pattern },
										shapes.map((shape, index) =>
											React.createElement(View, {
												key: `shape-${index}`,
												style: {
													position: 'absolute',
													left: `${Math.round(shape.x * 100)}%`,
													top: `${Math.round(shape.y * 100)}%`,
													width: Math.max(2, Math.round(shape.w * shapeScale)),
													height: Math.max(2, Math.round(shape.h * shapeScale)),
													borderRadius: shape.ring
														? Math.max(2, Math.round(shape.w * shapeScale)) / 2
														: 2,
													borderWidth: shape.ring ? 1 : 0,
													borderColor: accent,
													backgroundColor: shape.ring ? 'transparent' : accent,
													transform: [{ rotate: `${shape.rotate}deg` }],
												},
											}),
										),
									)
								: null,
						),
						...(Array.isArray(children) ? children : [children]),
					].filter(Boolean)
				: children,
		)

	const line = (
		name: string,
		avatar: any,
		fill: string,
		text: string,
	) => {
		const border = borderColourFor(current, fill)
		const head = React.createElement(
			View,
			{ style: st.previewHead },
			React.createElement(Text, { style: st.previewName }, name),
			React.createElement(Text, { style: st.previewTime }, 'Today at 9:12 PM'),
		)
		// The text draws in the plugin's own style. No colour override: the message
		// text belongs to Role Text Color and Custom Text Color.
		const textEl = React.createElement(Text, { style: st.previewText }, text)

		return React.createElement(
			View,
			{ style: st.previewRow },
			avatar,
			React.createElement(View, { style: { flex: 1 } }, head, bubble(fill, border, textEl)),
		)
	}

	// One colour for every bubble: his own message and the other person's take the
	// same fill, which is what he asked for.
	const fill = bubbleColourOf(current)

	return React.createElement(
		View,
		{ style: st.previewCard },
		line(
			me.name,
			me.avatar
				? React.createElement(Image, {
						source: { uri: me.avatar },
						style: { width: 24, height: 24, borderRadius: 12 },
					})
				: React.createElement(View, {
						style: [
							st.avatar,
							{
								width: 24,
								height: 24,
								borderRadius: 12,
								backgroundColor: fill,
							},
						],
					}),
			fill,
			'Are we still on for tonight?',
		),
		line('user', stockAvatar(24), fill, 'Yes, nine works for me.'),
	)
}

/* -------------------------------------------------------- country flags --- */

/**
 * One country in the picker: its flag, its name, and a tick when it is the one chosen.
 */
function CountryRow({
	country,
	selected,
	first,
	onPress,
}: {
	country: Country
	selected: boolean
	first?: boolean
	onPress: () => void
}) {
	return React.createElement(
		Pressable,
		{ style: [st.row, first ? st.rowFirst : null], onPress },
		React.createElement(
			View,
			{ style: st.flagLeft },
			React.createElement(Image, {
				source: { uri: country.uri },
				fadeDuration: 0,
				resizeMode: 'contain',
				style: st.flagThumb,
			}),
			React.createElement(Text, { style: st.label }, country.name),
		),
		selected ? React.createElement(Text, { style: st.toggleMark }, '✓') : null,
	)
}

/** Rows built in one pass. The picker opens with this many, not with 251. */
const FLAG_CHUNK = 24

/**
 * How far down the list has been built.
 *
 * The list only ever grows: a row that has been built keeps its key and its country, so
 * the row under his finger is the row that answers the tap. Building is what made this
 * list slow in the first place, and rebuilding it while he scrolled is what made a tap
 * land on a country he did not touch.
 */
let flagBuilt = FLAG_CHUNK
let flagFill: any = null

/** Stops building the list, which happens when he leaves the picker. */
function stopFlagFill() {
	if (flagFill) {
		clearTimeout(flagFill)
		flagFill = null
	}
}

/** Builds one more chunk of the list, then the next, until it is all there. */
function fillFlags(len: number) {
	flagFill = null
	if (flagBuilt >= len) return
	flagBuilt += FLAG_CHUNK
	redrawNow()
	if (flagBuilt < len) flagFill = setTimeout(() => fillFlags(len), 16)
}

function startFlagFill(len: number) {
	if (flagFill || flagBuilt >= len) return
	flagFill = setTimeout(() => fillFlags(len), 16)
}

/** Opens the picker at the top of the list, with only the first chunk built. */
function openFlagPicker() {
	stopFlagFill()
	flagBuilt = FLAG_CHUNK
	goPage('flags')
}

/** Back to the settings, from the arrow or from a pick. */
function closeFlagPicker() {
	stopFlagFill()
	goPage('main')
}

/**
 * The country flag picker: a search field, the chosen country pinned above the A to Z
 * run, and the countries below it.
 *
 * The list opens at once with the first rows and the rest arrive a chunk at a time, a
 * little ahead of his scroll; nothing is built before the screen is on. Tapping a
 * country picks it and closes; tapping the one already chosen clears it, which is how he
 * gets back to the normal style.
 */
function FlagPicker({ selected, onBack }: { selected: string; onBack: () => void }) {
	const [query, setQuery] = React.useState('')
	const scroller = React.useRef<any>(null)
	const chosen = countryOf(selected)
	// Filtering is by name only, and the pinned country is not repeated in the run below.
	const matches = countryMatches(query)
	const rest = chosen ? matches.filter(country => country.code !== chosen.code) : matches

	// What has been built, and no more. Each row carries its own country, so the tap can
	// only ever pick the country whose name and flag are under his finger.
	const built = Math.min(flagBuilt, rest.length)
	// One element per country, built once and kept: a redraw while the list grows hands
	// React the same row objects it already has, so nothing above the new chunk is made
	// again, and a row that has been drawn keeps its country and its flag.
	const rows = rest.slice(0, built).map((country, index) =>
		unit(`country|${country.code}|${index === 0 ? 'first' : ''}`, () =>
			React.createElement(CountryRow, {
				key: country.code,
				country,
				selected: false,
				first: index === 0,
				onPress: () => pickCountryNow(country.code),
			}),
		),
	)

	// The rest of the list, a chunk a frame. This is what makes the screen appear at once
	// instead of after 251 rows have been made.
	startFlagFill(rest.length)

	return React.createElement(
		ScrollView,
		{
			ref: scroller,
			style: st.page,
			contentContainerStyle: st.pageContent,
			scrollEventThrottle: 16,
			// Building the next chunk as he comes near the end of what is built: the list
			// grows under him, and nothing he has already seen is ever rebuilt.
			onScroll: (event: any) => {
				const y = Number(event?.nativeEvent?.contentOffset?.y)
				const height = Number(event?.nativeEvent?.layoutMeasurement?.height)
				const total = Number(event?.nativeEvent?.contentSize?.height)
				if (!Number.isFinite(y) || !Number.isFinite(height) || !Number.isFinite(total)) {
					return
				}
				if (flagBuilt >= rest.length) return
				// One screen from the end of what is built, and a chunk more appears.
				if (total - (y + height) > height) return
				flagBuilt += FLAG_CHUNK
				redrawNow()
			},
		},
		React.createElement(
			Pressable,
			{
				onPress: onBack,
				style: st.backRow,
				// The arrow is the only way back, so it takes a press a little outside it.
				hitSlop: { top: 12, bottom: 12, left: 16, right: 16 },
			},
			React.createElement(Text, { style: st.back }, '‹  test'),
		),
		React.createElement(Text, { style: st.title }, 'Country flags'),
		React.createElement(TextInput, {
			value: query,
			onChangeText: (next: string) => {
				setQuery(next)
				// A new search starts at the top of the list it finds.
				scroller.current?.scrollTo?.({ y: 0, animated: false })
			},
			placeholder: 'Search country',
			placeholderTextColor: C.muted,
			style: st.search,
		}),
		chosen ? React.createElement(Section, { label: 'Selected' }) : null,
		chosen
			? React.createElement(
					Card,
					null,
					unit(`countryPinned|${chosen.code}`, () =>
						React.createElement(CountryRow, {
							country: chosen,
							selected: true,
							first: true,
							onPress: () => pickCountryNow(''),
						}),
					),
				)
			: null,
		React.createElement(Section, { label: 'All countries' }),
		React.createElement(
			Card,
			null,
			rows.length > 0
				? rows
				: React.createElement(
						View,
						{ style: [st.row, st.rowFirst] },
						React.createElement(Text, { style: st.hint }, 'Nothing matches'),
					),
		),
	)
}

/* ------------------------------------------------------ the text colour --- */

/** Which end of the text gradient the wheel is on. */
let textEnd: 'from' | 'to' = 'from'
/** The Gradient switch as it stands in the page, saved with the pair on Done. */
let textOnEdit = false
/** True once he has switched the gradient off himself in this visit. */
let textOffByHand = false
/** The pair being edited, kept across the host's redraws until Done or the arrow. */
let textEdit: { from: string; to: string } = { from: '', to: '' }

/** Opens the text colour page on what is stored now. */
function openTextPage(current: Settings) {
	textEnd = 'from'
	textOnEdit = gradientOn(current)
	textOffByHand = false
	textEdit = {
		from: normaliseHex(current.textFrom) ?? '',
		to: normaliseHex(current.textTo) ?? '',
	}
	goPage('text')
}

/** Leaves the page without saving what the wheel was showing. */
function closeTextPage() {
	textEdit = { from: '', to: '' }
	textEnd = 'from'
	goPage('main')
}

/**
 * The text colour: one wheel, two ends.
 *
 * From and To are the colours the message text runs between, and the tabs switch which
 * end the wheel, the hex and the quick colours are editing. One end on its own is a pair
 * of the same colour, so the screen never holds half a gradient and he can see both ends
 * before he saves. Done saves both and closes; the arrow leaves them as they were.
 */
function TextColourPage({ onBack }: { onBack: () => void }) {
	const size = WHEEL_SIZE
	const shown = normaliseHex(textEdit[textEnd])

	/** Sets one end. The jar reads a pair, so an empty other end takes this colour. */
	const setEnd = (end: 'from' | 'to', hex: string) => {
		const clean = normaliseHex(hex)
		if (!clean) return
		textEdit[end] = clean
		// Choosing colours is asking for them to be painted. His own switch off wins: he
		// turned it off himself, so it stays off while he changes the pair.
		if (!textOnEdit && !textOffByHand) textOnEdit = true
		const other = end === 'from' ? 'to' : 'from'
		if (!normaliseHex(textEdit[other])) textEdit[other] = clean
		redrawNow()
	}

	const responder = React.useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: (event: any) =>
					setEnd(
						textEnd,
						wheelAt(size, event.nativeEvent.locationX, event.nativeEvent.locationY),
					),
				onPanResponderMove: (event: any) =>
					setEnd(
						textEnd,
						wheelAt(size, event.nativeEvent.locationX, event.nativeEvent.locationY),
					),
			}),
		[size],
	)

	const done = () => {
		const from = normaliseHex(textEdit.from)
		const to = normaliseHex(textEdit.to)
		// One patch, so the two ends reach the jar in one style and not two. The switch
		// goes in only when it says something the storage does not already say, so a page
		// he opened and left alone sends nothing.
		const patch: Partial<Settings> = {
			textFrom: from ? from.toLowerCase() : '',
			textTo: to ? to.toLowerCase() : '',
		}
		if (textOnEdit !== gradientOn(settings())) patch.textOn = textOnEdit
		applyNow(patch)
		closeTextPage()
	}

	return React.createElement(
		ScrollView,
		{ style: st.page, contentContainerStyle: st.pageContent },
		React.createElement(
			Pressable,
			{
				onPress: onBack,
				style: st.backRow,
				hitSlop: { top: 12, bottom: 12, left: 16, right: 16 },
			},
			React.createElement(Text, { style: st.back }, '‹  test'),
		),
		React.createElement(Text, { style: st.title }, 'Custom Text Color'),
		// The switch that decides whether the pair is painted at all. It is part of the
		// page: Done saves it with the pair, and the arrow leaves both as they were.
		React.createElement(
			Card,
			null,
			React.createElement(
				View,
				{ style: [st.row, st.rowFirst] },
				React.createElement(Text, { style: st.label }, 'Gradient'),
				React.createElement(Switch, {
					value: textOnEdit,
					onValueChange: (next: boolean) => {
						textOnEdit = next === true
						textOffByHand = !textOnEdit
						redrawNow()
					},
				}),
			),
		),
		React.createElement(
			View,
			{ style: { marginTop: 14 } },
			React.createElement(Segmented, {
				options: [
					{ key: 'from' as const, label: 'From' },
					{ key: 'to' as const, label: 'To' },
				],
				// Full width, the way his screenshot has it.
				fill: true,
				value: textEnd,
				onChange: (next: 'from' | 'to') => {
					textEnd = next
					redrawNow()
				},
			}),
		),
		React.createElement(
			View,
			{
				style: {
					width: size,
					height: size,
					alignSelf: 'center',
					marginTop: 14,
				},
				...responder.panHandlers,
			},
			React.createElement(Image, {
				source: { uri: WHEEL_URI },
				style: { width: size, height: size, borderRadius: size / 2 },
			}),
		),
		React.createElement(
			View,
			{ style: [st.sheetRow, { marginTop: 14 }] },
			React.createElement(View, {
				style: shown ? [st.swatch, { backgroundColor: shown }] : st.swatchOpen,
			}),
			React.createElement(
				Text,
				{ style: st.sheetHex },
				shown ? shown.toUpperCase() : 'Not set',
			),
			React.createElement(
				Pressable,
				{ style: st.done, onPress: done },
				React.createElement(Text, { style: st.doneText }, 'Done'),
			),
		),
		React.createElement(
			View,
			{ style: [st.quickRow, { marginTop: 14 }] },
			...SWATCHES.map(hex =>
				React.createElement(Pressable, {
					key: hex,
					onPress: () => setEnd(textEnd, hex),
					style: [st.swatch, { backgroundColor: hex }],
				}),
			),
		),
	)
}

/* ------------------------------------------------------------ blacklist --- */

function guildName(id: string): string {
	try {
		return Stores.GuildStore?.getGuild?.(id)?.name ?? id
	} catch {
		return id
	}
}

function dmName(id: string): string {
	try {
		const channel = Stores.ChannelStore?.getChannel?.(id)
		const recipients: string[] = channel?.recipients ?? []
		const first = recipients[0]
		const user = first ? Stores.UserStore?.getUser?.(first) : undefined
		return user?.globalName ?? user?.username ?? id
	} catch {
		return id
	}
}

function allGuilds(): { id: string; name: string }[] {
	try {
		const guilds = Stores.GuildStore?.getGuilds?.() ?? {}
		return Object.values(guilds)
			.map((guild: any) => ({ id: String(guild.id), name: String(guild.name ?? guild.id) }))
			.sort((a, b) => a.name.localeCompare(b.name))
	} catch {
		return []
	}
}

function allDms(): { id: string; name: string }[] {
	try {
		const ids: string[] =
			Stores.PrivateChannelSortStore?.getPrivateChannelIds?.() ??
			Stores.ChannelStore?.getSortedPrivateChannels?.()?.map((c: any) => c.id) ??
			[]
		return ids.map(id => ({ id, name: dmName(id) }))
	} catch {
		return []
	}
}

function BlacklistPage({
	current,
	onBack,
	onChange,
}: {
	current: Settings
	onBack: () => void
	onChange: (patch: Partial<Settings>) => void
}) {
	const [query, setQuery] = React.useState('')
	const needle = query.trim().toLowerCase()

	const dms = allDms().filter(item => !needle || item.name.toLowerCase().includes(needle))
	const servers = allGuilds().filter(item => !needle || item.name.toLowerCase().includes(needle))

	const toggle = (list: 'blockedDms' | 'blockedServers', id: string) => {
		const has = current[list].includes(id)
		onChange({
			[list]: has
				? current[list].filter(value => value !== id)
				: [...current[list], id],
		} as Partial<Settings>)
	}

	const list = (
		title: string,
		items: { id: string; name: string }[],
		key: 'blockedDms' | 'blockedServers',
	) =>
		React.createElement(
			View,
			{ style: { marginTop: 12 } },
			React.createElement(Section, { label: `${title} · ${current[key].length}` }),
			React.createElement(
				Card,
				null,
				...items.slice(0, 40).map((item, index) =>
					React.createElement(
						Pressable,
						{
							key: item.id,
							style: [st.row, index === 0 ? st.rowFirst : null],
							onPress: () => toggle(key, item.id),
						},
						React.createElement(Text, { style: st.label }, item.name),
						React.createElement(
							Text,
							{ style: st.toggleMark },
							current[key].includes(item.id) ? '✕' : '＋',
						),
					),
				),
				items.length === 0
					? React.createElement(
							View,
							{ style: [st.row, st.rowFirst] },
							React.createElement(Text, { style: st.hint }, 'Nothing matches'),
						)
					: null,
			),
		)

	return React.createElement(
		ScrollView,
		{ style: st.page, contentContainerStyle: st.pageContent },
		React.createElement(
			Pressable,
			{ onPress: onBack, style: st.backRow },
			React.createElement(Text, { style: st.back }, '‹  test'),
		),
		React.createElement(Text, { style: st.title }, 'Blacklist'),
		React.createElement(
			Text,
			{ style: st.hint },
			'Nothing here gets a bubble. Their chats stay exactly as Discord draws them.',
		),
		React.createElement(TextInput, {
			value: query,
			onChangeText: setQuery,
			placeholder: 'Search DMs and servers',
			placeholderTextColor: C.muted,
			style: st.search,
		}),
		list('DMs', dms, 'blockedDms'),
		list('Servers', servers, 'blockedServers'),
	)
}

/* -------------------------------------------------------------- settings --- */

type Page = 'main' | 'flags' | 'text'

/** The page on screen, kept across the host's redraws of this component. */
let pageNow: Page = 'main'

/** Opens a page or comes back, through whichever instance is on screen. */
let pageGo: ((next: Page) => void) | null = null
const goPage = (next: Page) => pageGo?.(next)

/**
 * Applies a country, through whichever instance is on screen.
 *
 * A row is built once and kept, so it cannot close over the instance that built it: it
 * calls this instead, which always reaches the screen that is on display.
 */
let pickCountry: ((code: string) => void) | null = null
const pickCountryNow = (code: string) => pickCountry?.(code)

/**
 * When the screen was last drawn, and how long a silence means the settings were closed.
 *
 * The host redraws this screen many times while it is open, and those draws come close
 * together. A draw after a silence is the settings being opened again, and that always
 * lands on the main page - not on the country list he left open last time.
 */
let lastDrawAt = 0
const OPEN_GAP_MS = 2000

let reportedMissing = false
/** Draws in one open before the screen says it is drawing itself in a loop. */
const LOOP_AFTER = 30

/**
 * The handlers the screen is running with right now.
 *
 * A cached piece holds the handler that came with the build that made it, and a second
 * visit to this screen is a second component instance: the first instance's state setter
 * writes to a screen that is no longer on display. So a piece calls through this pointer
 * instead of closing over an instance, and always reaches the one that is live.
 */
type LiveScreen = {
	apply: (patch: Partial<Settings>, quiet?: boolean) => void
	settle: () => void
	pick: (which: 'colour' | 'colourB' | 'border' | null) => void
	/** Checks a link and, when it passes, puts it in charge of the fill. */
	setPicture: (url: string) => void
	/** Redraws the screen on the instance that is on display. */
	redraw: () => void
}

let liveScreen: LiveScreen | null = null

const applyNow = (patch: Partial<Settings>, quiet?: boolean) => liveScreen?.apply(patch, quiet)
const settleNow = () => liveScreen?.settle()
const pickNow = (which: 'colour' | 'colourB' | 'border' | null) => liveScreen?.pick(which)
const setPictureNow = (url: string) => liveScreen?.setPicture(url)
const redrawNow = () => liveScreen?.redraw()

/**
 * One source object per picture link.
 *
 * A new `{ uri }` object on every build is a new source to the image view, and his
 * connection is slow enough that a re-request per drag step would be felt: the object
 * is made once per link and handed back, so the view sees the same source it already
 * has. The same object also means no re-decode of a picture that has not changed.
 */
const sources = new Map<string, { uri: string }>()

function pictureSource(url: string): { uri: string } {
	const hit = sources.get(url)
	if (hit) return hit
	const made = { uri: url }
	if (sources.size > 40) sources.clear()
	sources.set(url, made)
	return made
}

/**
 * The screen's reusable pieces.
 *
 * A drag used to rebuild every element on this screen once per step. A unit is one
 * piece of it, built once and kept until a value it shows changes; the key names every
 * value the unit reads, so a changed value is a new key and a stale element cannot
 * happen. React gets the identical object back for everything a step did not touch and
 * skips those subtrees entirely.
 */
const units = new Map<string, any>()

/** How many units a build had to build rather than reuse. */
let unitsNew = 0

function unit(key: string, build: () => any): any {
	const hit = units.get(key)
	if (hit !== undefined) return hit
	const made = build()
	unitsNew += 1
	// The keys carry values, so they accumulate: a colour of his own is a new one every
	// time he picks. Starting over costs one rebuild and keeps the map small.
	if (units.size > 600) units.clear()
	units.set(key, made)
	return made
}

/** Every value the preview draws, so only a change to one of them rebuilds it. */
function previewKey(current: Settings): string {
	return [
		1,
		current.preset,
		bubbleColourOf(current),
		current.colourB ?? '',
		current.fill,
		current.borderWidth,
		current.borderColour,
		current.border,
		current.radius,
		current.padding,
		typeof current.imageUrl === 'string' ? current.imageUrl : '',
	].join('|')
}

/**
 * What one gesture cost, in the only terms that matter here: how many changes it made,
 * what building the tree took, what the handlers took, and what the pushes to the jar
 * took. Logged when the finger comes up (or after a tap), so his next log says where
 * the time went instead of us guessing at it.
 */
const gesture = {
	changes: 0,
	builds: 0,
	buildMs: 0,
	units: 0,
	handlerMs: 0,
	startedAt: 0,
	/** When the last change landed, for the gap between two gesture callbacks. */
	lastAt: 0,
	gapMs: 0,
	gapMax: 0,
	/** How late a 0 ms timer fired: the JS thread's own backlog, whoever caused it. */
	lagMs: 0,
	lagMax: 0,
	/** How many times the preview drew his picture during the gesture. */
	pictures: 0,
}

/**
 * How busy the JS thread is, measured from inside it.
 *
 * A 0 ms timer runs as soon as the thread is free. If it fires 300 ms late, the thread
 * was busy with work that is not this screen's - another plugin's, or the client's - and
 * nothing here would have helped. If it fires at once while the next gesture callback is
 * still 300 ms away, the block is on the other side of the bridge: the UI thread, an
 * image decode, or the gesture dispatch itself.
 */
function probeThread(): void {
	const at = Date.now()
	setTimeout(() => {
		const late = Date.now() - at
		gesture.lagMs += late
		if (late > gesture.lagMax) gesture.lagMax = late
	}, 0)
}

function beginChange(): void {
	if (gesture.changes === 0) {
		gesture.startedAt = Date.now()
		resetPushCost()
	}
	gesture.changes += 1
}

/**
 * Writes the gesture's numbers to the log and starts a new one.
 *
 * A drag is worth a line; a single tap is not, because his log is what he copies and
 * sends, and one line per chip would bury everything else in it. Only a gesture that
 * moved more than once, or a slider letting go, says anything.
 */
function endGesture(where: string): void {
	if (gesture.changes === 0) return
	if (where === 'tap' && gesture.changes < 2) {
		gesture.changes = 0
		gesture.builds = 0
		gesture.buildMs = 0
		gesture.units = 0
		gesture.handlerMs = 0
		gesture.startedAt = 0
		gesture.lastAt = 0
		gesture.gapMs = 0
		gesture.gapMax = 0
		gesture.lagMs = 0
		gesture.lagMax = 0
		gesture.pictures = 0
		resetPushCost()
		return
	}
	const cost = pushCost()
	const took = Date.now() - gesture.startedAt
	log(
		`settings: ${where} took ${took}ms, ${gesture.changes} change${gesture.changes === 1 ? '' : 's'}, tree ${gesture.buildMs}ms in ${gesture.builds} build${gesture.builds === 1 ? '' : 's'}, units ${gesture.units} new of ${units.size}, handlers ${gesture.handlerMs}ms, pushes ${cost.count} (${cost.totalMs}ms, last ${cost.lastMs}ms), gaps ${Math.round(gesture.gapMs / Math.max(1, gesture.changes - 1))}ms avg / ${gesture.gapMax}ms max, js lag ${gesture.lagMax}ms max, picture ${gesture.pictures}x`,
	)
	gesture.changes = 0
	gesture.builds = 0
	gesture.buildMs = 0
	gesture.units = 0
	gesture.handlerMs = 0
	gesture.startedAt = 0
	gesture.lastAt = 0
	gesture.gapMs = 0
	gesture.gapMax = 0
	gesture.lagMs = 0
	gesture.lagMax = 0
	gesture.pictures = 0
	resetPushCost()
}

export default function SettingsScreen() {
	const [current, setCurrent] = React.useState<Settings>(() => settings())
	const draws = React.useRef(0)
	// Our own writes, counted so a draw count can be read: draws without writes are
	// the client redrawing, and draws with writes are ours.
	const writes = React.useRef(0)
	const said = React.useRef(false)
	// The link as he is typing it. The field applies on Set, not on every keystroke: a
	// half-typed link used to go straight to the jar and be saved.
	const pictureDraft = React.useRef<string | null>(null)
	// What the picture line says: a link being checked, or why it was refused.
	const [pictureNote, setPictureNote] = React.useState('')
	const checking = React.useRef(false)
	const openedAt = React.useRef(0)
	if (draws.current === 0) openedAt.current = Date.now()
	draws.current++

	// Once per session: if a part of the runtime never arrived, the log says which
	// part, instead of leaving an empty screen with nothing to go on.
	if (!reportedMissing) {
		reportedMissing = true
		try {
			const missing = missingRuntime()
			if (missing.length > 0) log(`settings: runtime missing ${missing.join(', ')}`)
			else log('settings: runtime complete')
		} catch {
			log('settings: could not check the runtime')
		}
	}
	// A draw that follows a silence is the settings opened again: land on the main page.
	const drawnAt = Date.now()
	if (lastDrawAt > 0 && drawnAt - lastDrawAt > OPEN_GAP_MS) {
		pageNow = 'main'
		stopFlagFill()
	}
	lastDrawAt = drawnAt

	// Which page is open. It lives outside the component because the host redraws this
	// screen with a fresh instance whenever it likes, and a page he opened must not snap
	// shut under his finger.
	const page = pageNow
	const [, bumpPage] = React.useState(0)
	const setPage = React.useCallback((next: Page) => {
		pageNow = next
		bumpPage(count => count + 1)
	}, [])
	// The pieces and the country list reach the page through this, so a cached element
	// cannot open or close a page on an instance that is no longer on screen.
	pageGo = setPage
	// A country is applied and the list closes in one go: the tap must not wait for a
	// second pass to reach the jar or to leave the page.
	pickCountry = (code: string) => {
		applyNow({ flag: code })
		closeFlagPicker()
	}
	// One counter that redraws this instance when the list builds another chunk.
	const [, bumpTick] = React.useState(0)
	// Which end the wheel is editing. A fill has two ends now: `colour` is where the
	// blend starts and `colourB` is where it runs to, and the ring on the row shows
	// which of them the wheel is on.
	const [picking, setPicking] = React.useState<null | 'colour' | 'colourB' | 'border'>(null)
	const [end, setEnd] = React.useState<'colour' | 'colourB'>('colour')

	// Every change goes to the jar as well as into storage: the bubble is drawn on
	// the Android side, so the settings are only real once they have been sent.
	const apply = React.useCallback((patch: Partial<Settings>, quiet = false) => {
		// A write that changes nothing is not a change: 1.2.17 sent every event through
		// here, and on his phone that redrew the screen once a second for a value that
		// was already saved.
		const before = settings()
		const keys = Object.keys(patch) as (keyof Settings)[]
		if (keys.every(key => before[key] === patch[key])) return

		const started = Date.now()
		// The gap between two gesture callbacks, and how busy the thread was in it. A
		// drag that takes ten seconds with a few milliseconds of our work has to say
		// where the rest went, and these two numbers are what say it.
		if (gesture.changes > 0) {
			const gap = started - gesture.lastAt
			gesture.gapMs += gap
			if (gap > gesture.gapMax) gesture.gapMax = gap
		}
		gesture.lastAt = started
		probeThread()
		const next = update(patch)
		writes.current += 1
		setCurrent(next)
		// A drag is quiet: the pill in the preview follows his finger through the state
		// alone, and the jar is pushed once when he lets go. A tap pushes at once, because
		// there is no drag to wait for.
		if (!quiet) pushStyle(next)
		beginChange()
		gesture.handlerMs += Date.now() - started
		if (!quiet) endGesture('tap')
	}, [])

	/**
	 * Set: check the link, then put it in charge of the fill.
	 *
	 * Two rules from him, both checked before anything is applied: no GIF, and nothing
	 * over a megabyte. A refusal says why on the line under the field rather than doing
	 * nothing, and the check asks the server for the type and the length instead of
	 * pulling the file, because his connection is slow enough that a big link would
	 * otherwise hold this screen for minutes.
	 */
	const setPicture = React.useCallback((url: string) => {
		const link = url.trim()
		if (link === '') {
			setPictureNote('')
			apply({ imageUrl: '' })
			return
		}
		// The rules that need no network are decided here, so a GIF is refused at once
		// instead of after a round trip that would say the same thing.
		const problem = pictureProblem(link)
		if (problem) {
			setPictureNote(problem)
			return
		}
		if (checking.current) return
		checking.current = true
		setPictureNote('Checking the link...')
		checkPicture(link)
			.then(result => {
				if (!result.ok) {
					setPictureNote(result.reason)
					return
				}
				setPictureNote('')
				// A picture is the fill, and a picked style paints its pattern and its
				// stops over the fill, so the style comes off with it: Default is the one
				// style that sends neither, which is what lets the picture show.
				const plain = presetById('default')
				apply({
					imageUrl: link,
					preset: plain ? plain.id : '',
					colour: firstStop(plain),
					colourB: '',
				})
			})
			.catch(() => setPictureNote('Could not check that link'))
			.then(() => {
				checking.current = false
			})
	}, [])

	/** The end of a drag: one push for the value he stopped on. */
	const settle = React.useCallback(() => {
		// A finger that came down and up without changing the value has nothing to send:
		// a push makes the jar repaint every row it holds.
		if (gesture.changes === 0) return
		pushStyle(settings())
		endGesture('drag')
	}, [])

	const colourRow = (
		label: string,
		value: string,
		which: 'colour' | 'border',
		first?: boolean,
	) =>
		React.createElement(
			Row,
			{ label, first },
			React.createElement(Text, { style: st.hex }, value.toUpperCase()),
			React.createElement(Pressable, {
				onPress: () => pickNow(which),
				style: [st.swatch, { backgroundColor: value }],
			}),
			React.createElement(Pressable, {
				onPress: () => pickNow(which),
				style: st.wheelButton,
			}),
		)

	// A style sets the one colour, with the gradient stops when the style has them.
	// Picking a colour by hand afterwards clears the selection, so the screen never
	// claims a style it is not showing.
	const pickPreset = React.useCallback((preset: Preset) => {
		// A style brings its own stops, so a second colour of his own goes with the
		// style he had: keeping it would blend his colour into a style that says
		// something else, and the strip would claim a look the bubbles are not showing.
		//
		// A picture goes too, for the same reason: the style's pattern and stops are
		// painted over the fill, and the picture is the fill, so the two cannot both be
		// what the bubble looks like. Whichever he picked last is the one he gets, and
		// the picture line says so rather than leaving him wondering where it went.
		const hadPicture = typeof current.imageUrl === 'string' && current.imageUrl.trim() !== ''
		if (hadPicture) setPictureNote('The picture was removed: a style is its own fill')
		applyNow({
			preset: preset.id,
			colour: firstStop(preset),
			colourB: '',
			...(hadPicture ? { imageUrl: '' } : {}),
		})
	}, [])

	// One line per open, not one per draw: the client redraws this screen whenever
	// its host does, and a line each time filled the log in seconds. If it really is
	// drawing itself in a loop, that is said once, with the count.
	React.useEffect(() => {
		log('settings: open')
	}, [])

	if (!said.current && draws.current > LOOP_AFTER) {
		said.current = true
		// The window matters: thirty draws in two seconds is a loop, thirty spread
		// over a sheet animation is the host redrawing and is not. The write count
		// says which of the two it is: our own writes are counted, so a draw count
		// with almost no writes behind it is the client redrawing on its own.
		log(
			`settings: drew ${draws.current} times in ${Date.now() - openedAt.current}ms of one open, ${writes.current} from us`,
		)
	}

	// The host redraws this screen whenever it likes - the settings sheet animating
	// open, a store changing elsewhere - and every one of those draws rebuilt this
	// whole tree. Built once per change now: a host redraw gets the same elements
	// back, and React does nothing with them.

	// Handed to the cached pieces: they call through this, so a second visit to the
	// screen cannot leave a button writing to the first visit's state.
	liveScreen = {
		apply,
		settle,
		setPicture,
		redraw: () => bumpTick(count => count + 1),
		pick: which => {
			if (which === 'colour' || which === 'colourB') setEnd(which)
			setPicking(which)
		},
	}

	// The pieces of the screen a drag must not touch.
	//
	// Every step of a drag used to rebuild the whole tree: 1153 elements, thirty-four
	// times in one drag, and the style grid alone is 933 of them. A unit is one of those
	// pieces, built once and kept until a value it shows changes. The key names every
	// value the unit reads, so a stale element is not possible: a changed value is a new
	// key. A radius drag now rebuilds the preview and the radius row, and gets the rest
	// back as the identical element objects, which React skips.
	const picture = typeof current.imageUrl === 'string' ? current.imageUrl : ''
	// The bar between the two ends: the blend he will get, drawn with the same bands the
	// pill uses, so the row and the bubble cannot disagree about the mix.
	const blendStops = customStops(current)
	const fillBlend = blendStops
		? React.createElement(
				View,
				{ style: st.blendBar },
				React.createElement(GradientFill, { stops: blendStops, steps: 12 }),
			)
		: null

	const slider = (label: string, field: keyof Settings, max: number) =>
		unit(`slider|${label}|${String(current[field])}`, () =>
			React.createElement(Slider, {
				label,
				value: current[field] as number,
				max,
				// Quiet while the finger is down: the preview follows through the state
				// alone, and one push lands when he lets go.
				onChange: (next: number) => applyNow({ [field]: next } as Partial<Settings>, true),
				onRelease: settleNow,
			}),
		)

	const screen = React.useMemo(() => {
	const buildStart = Date.now()
	unitsNew = 0
	try {
	// The picker is not part of the cached tree: it is the list he scrolls, and its
	// rows are built from where it is.
	if (page !== 'main') return null

	return React.createElement(
		View,
		{ style: { flex: 1 } },
		React.createElement(
			ScrollView,
			{ style: st.page, contentContainerStyle: st.pageContent },
			unit('title', () => React.createElement(Text, { style: st.title }, 'test')),

			// The shape, colours and radius, drawn here so a change can be seen before
			// it is on a message. This is the piece a drag has to rebuild: it is the one
			// following his finger.
			unit(`preview|${previewKey(current)}`, () =>
				React.createElement(BubblePreview, { current }),
			),

			unit('section|colour', () => React.createElement(Section, { label: 'Colour' })),
			React.createElement(
				Card,
				null,
				// No Bubble row: a bubble is always drawn, and nothing on this screen turns
				// it off. The key it used to write is still in storage and is ignored.
				// Where the bubble sits, and which chats it appears in. Both are the whole
				// screen's, not one style's, so they come before the colour.
				unit(`alignMineRow|${current.alignMine}`, () =>
					React.createElement(
						View,
						{ style: st.mini },
						React.createElement(
							View,
							{ style: st.miniHead },
							React.createElement(Text, { style: st.label }, 'Mine'),
							React.createElement(
								Text,
								{ style: st.value },
								current.alignMine === 'left' ? 'Left' : 'Right',
							),
						),
						React.createElement(Segmented, {
							options: SIDES,
							value: current.alignMine,
							onChange: (next: Side) => applyNow({ alignMine: next }),
						}),
					),
				),
				unit(`alignOthersRow|${current.alignOthers}`, () =>
					React.createElement(
						View,
						{ style: st.mini },
						React.createElement(
							View,
							{ style: st.miniHead },
							React.createElement(Text, { style: st.label }, 'Others'),
							React.createElement(
								Text,
								{ style: st.value },
								current.alignOthers === 'left' ? 'Left' : 'Right',
							),
						),
						React.createElement(Segmented, {
							options: SIDES,
							value: current.alignOthers,
							onChange: (next: Side) => applyNow({ alignOthers: next }),
						}),
					),
				),
				unit(`chatsRow|${current.chats}`, () =>
					React.createElement(
						View,
						{ style: st.mini },
						React.createElement(
							View,
							{ style: st.miniHead },
							React.createElement(Text, { style: st.label }, 'Chats'),
							React.createElement(
								Text,
								{ style: st.value },
								SCOPES.find(one => one.key === current.chats)?.label ?? 'Both',
							),
						),
						React.createElement(Segmented, {
							options: SCOPES,
							value: current.chats,
							onChange: (next: Chats) => applyNow({ chats: next }),
						}),
					),
				),
				// One colour for every bubble, his own messages included, and a second one
				// when he wants the fill to blend. The ring marks the end the wheel edits,
				// the bar between the two is the blend itself, and the + is what turns a
				// flat bubble into one.
				unit(
					`fillRow|${bubbleColourOf(current)}|${current.colourB ?? ''}|${end}`,
					() =>
						React.createElement(
							Row,
							{ label: 'Bubble colour' },
							React.createElement(
								Text,
								{ style: st.hex },
								(end === 'colourB' && normaliseHex(current.colourB)
									? normaliseHex(current.colourB)
									: bubbleColourOf(current)
								).toUpperCase(),
							),
							React.createElement(Pressable, {
								style: [
									st.endSwatch,
									{ backgroundColor: bubbleColourOf(current) },
									end === 'colour' ? st.endRing : null,
								],
								onPress: () => pickNow('colour'),
							}),
							fillBlend,
							normaliseHex(current.colourB)
								? React.createElement(Pressable, {
										style: [
											st.endSwatch,
											{ backgroundColor: normaliseHex(current.colourB) },
											end === 'colourB' ? st.endRing : null,
										],
										onPress: () => pickNow('colourB'),
									})
								: React.createElement(
										Pressable,
										{
											style: st.addEnd,
											onPress: () => {
												// The second colour starts as the first one, so the row
												// shows a second end straight away and the wheel opens on it.
												applyNow({ colourB: bubbleColourOf(current) })
												pickNow('colourB')
											},
										},
										React.createElement(Text, { style: st.addEndText }, '+'),
									),
						),
				),
				unit(`colourStrip|${current.preset}`, () =>
					React.createElement(
						ScrollView,
						{
							horizontal: true,
							showsHorizontalScrollIndicator: false,
							style: st.presetStrip,
							contentContainerStyle: st.presetRow,
						},
						presetsIn('Colour').map(preset =>
							React.createElement(
								Pressable,
								{ key: preset.id, onPress: () => pickPreset(preset), style: st.presetChip },
								React.createElement(
									View,
									{ style: st.swatchBox },
									swatchFor(preset),
									current.preset === preset.id
										? React.createElement(View, { style: st.presetRing })
										: null,
								),
								React.createElement(Text, { style: st.presetName }, preset.name),
							),
						),
					),
				),
				// A picture for the pill, with its own small preview and a Set button he
				// can reach. The field no longer applies on every keystroke: a half-typed
				// link used to go straight to the jar, and the whole block sat below the
				// fold with nothing to press.
				unit(`picture|${picture}`, () =>
					React.createElement(
						View,
						{ style: st.pictureBlock },
						React.createElement(
							View,
							{ style: st.pictureHead },
							React.createElement(Text, { style: st.label }, 'Bubble picture'),
							React.createElement(
								View,
								{ style: st.pictureThumbBox },
								picture
									? React.createElement(Image, {
											// The same source object the preview uses, so the picture is
											// decoded once for both.
											source: pictureSource(picture),
											fadeDuration: 0,
											resizeMode: 'cover',
											style: st.pictureThumb,
										})
									: React.createElement(Text, { style: st.pictureThumbNone }, 'none'),
							),
						),
						// One line: the link, Clear when there is one, and Set. The Set button
						// has to be on the line the field is on, because this block is already
						// the last thing the screen shows and a button under it lands below the
						// fold, which is how it got lost the first time.
						React.createElement(
							View,
							{ style: st.pictureInputRow },
							React.createElement(TextInput, {
								defaultValue: picture,
								onChangeText: (text: string) => {
									pictureDraft.current = text
								},
								placeholder: 'Paste an image link',
								placeholderTextColor: C.muted,
								autoCapitalize: 'none',
								autoCorrect: false,
								style: st.imageInput,
							}),
							picture
								? React.createElement(
										Pressable,
										{
											style: st.clearButton,
											onPress: () => {
												pictureDraft.current = ''
												setPictureNow('')
											},
										},
										React.createElement(Text, { style: st.clearText }, 'Clear'),
									)
								: null,
							React.createElement(
								Pressable,
								{
									style: st.setButton,
									// The link is checked before it is applied, and the reason it was
									// refused goes on the line under the field.
									onPress: () => setPictureNow(pictureDraft.current ?? picture),
								},
								React.createElement(Text, { style: st.setText }, 'Set'),
							),
						),
						picture
							? React.createElement(
									Text,
									{ style: st.hint },
									'Drawn inside the pill instead of the colour. If it cannot load, the colour comes back.',
								)
							: null,
					),
				),
				// Under the block rather than inside it: a kept piece cannot show a line
				// that changes without being rebuilt, and rebuilding it would throw away
				// what he has typed in the field.
				pictureNote
					? React.createElement(Text, { style: st.pictureNote }, pictureNote)
					: null,
				// The jar paints the fill and the border at these two percentages now,
				// so both sliders change the pill on the phone, not only the preview.
				slider('Fill transparency', 'fill', 100),
				slider('Radius', 'radius', 34),
				slider('Border width', 'borderWidth', 8),
				unit(`colourRow|border|${current.borderColour}`, () =>
					colourRow('Border colour', current.borderColour, 'border'),
				),
				slider('Border transparency', 'border', 100),
				slider('Padding', 'padding', 24),
				// No avatar-inside row: the jar accepts the key and ignores it, and he
				// does not accept a control that does nothing.
				// No custom text colour row: the message text is not this plugin's to
				// colour. Role Text Color and Custom Text Color own it, and two plugins
				// writing one field would fight without saying so.
			),

			// What else gets a bubble. Text always does and has no switch; these two are
			// his, both off, so a fresh install is text only. Each one is a press row for
			// the same reason the Bubble row is: a host switch reports its own state back
			// on every redraw, and every one of those echoes was a write and a style sent.
			MEDIA_SWITCHES_SUPPORTED
				? React.createElement(Section, { label: 'Messages without text' })
				: null,
			MEDIA_SWITCHES_SUPPORTED
				? React.createElement(
				Card,
				null,
				React.createElement(
					Pressable,
					{
						style: st.pressRow,
						onPress: () => apply({ mediaImages: settings().mediaImages !== true }),
					},
					React.createElement(Text, { style: st.label }, 'Images'),
					React.createElement(Text, { style: st.value }, current.mediaImages ? 'On' : 'Off'),
				),
				React.createElement(
					Pressable,
					{
						style: st.pressRow,
						onPress: () => apply({ mediaStickers: settings().mediaStickers !== true }),
					},
					React.createElement(Text, { style: st.label }, 'Stickers and emojis'),
					React.createElement(Text, { style: st.value }, current.mediaStickers ? 'On' : 'Off'),
				),
			)
				: null,

			unit('section|styles', () => React.createElement(Section, { label: 'Styles' })),
			unit(`styleGrid|${current.preset}`, () =>
				React.createElement(
					Card,
					null,
					React.createElement(
						View,
						{ style: st.presetGrid },
						STYLE_PRESETS.map(preset =>
							React.createElement(
								Pressable,
								{ key: preset.id, onPress: () => pickPreset(preset), style: st.presetChip },
								React.createElement(
									View,
									{ style: st.swatchBox },
									swatchFor(preset),
									current.preset === preset.id
										? React.createElement(View, { style: st.presetRing })
										: null,
								),
								React.createElement(Text, { style: st.presetName }, preset.name),
							),
						),
					),
				),
			),

			// The country flag: a plain card row, the shape Copy log has, with the flag on it
			// and the country it stands for at the end of it.
			unit(`flagRow|${current.flag}`, () => {
				const chosen = countryOf(current.flag)
				return React.createElement(
					Pressable,
					{ style: st.flagRow, onPress: openFlagPicker },
					chosen
						? React.createElement(Image, {
								source: { uri: chosen.uri },
								fadeDuration: 0,
								resizeMode: 'contain',
								style: st.flagThumbSmall,
							})
						: null,
					React.createElement(Text, { style: st.label }, 'Country flags'),
					React.createElement(
						Text,
						{ style: st.flagValue },
						chosen ? chosen.name : 'None',
					),
				)
			}),

			// The text colour: the pair he set, as two small swatches, or None. The page
			// behind it is where the wheel is.
			unit(`textRow|${current.textFrom}|${current.textTo}|${gradientOn(current)}`, () => {
				const from = normaliseHex(current.textFrom)
				const to = normaliseHex(current.textTo)
				const pair = from && to ? [from, to] : null
				// Off keeps the pair on the row, dimmed: he can see the colours and that
				// they are not being painted without opening the page.
				const on = gradientOn(current)
				return React.createElement(
					Pressable,
					{ style: st.flagRow, onPress: () => openTextPage(settings()) },
					React.createElement(Text, { style: st.label }, 'Custom Text Color'),
					pair
						? React.createElement(
								View,
								{ style: on ? st.swatchPair : [st.swatchPair, st.swatchOff] },
								React.createElement(View, {
									style: [st.swatchSmall, { backgroundColor: pair[0] }],
								}),
								React.createElement(View, {
									style: [st.swatchSmall, { backgroundColor: pair[1] }],
								}),
							)
						: React.createElement(Text, { style: st.flagValue }, 'None'),
				)
			}),

			unit('copyRow', () =>
				React.createElement(
					Pressable,
					{
						style: st.copyRow,
						// The jar's status goes into the log immediately before the copy, so
						// the text he pastes carries the jar's own numbers.
						onPress: () => {
							logStatus()
							copyLog()
						},
					},
					React.createElement(Text, { style: st.label }, 'Copy log'),
				),
			),
		),
		React.createElement(ColourWheel, {
			visible: picking !== null,
			which: picking === 'border' ? 'border' : picking === 'colourB' ? 'colourB' : 'colour',
			colour:
				picking === 'border'
					? current.borderColour
					: picking === 'colourB'
						? normaliseHex(current.colourB) ?? bubbleColourOf(current)
						: bubbleColourOf(current),
			onEnd: which => {
				setEnd(which)
				setPicking(which)
			},
			onPreview: hex => {
				const clean = normaliseHex(hex)
				if (!clean) return
				if (picking === 'border') apply({ borderColour: clean }, true)
				// Either end of the fill is his own colour, so the style comes off: the
				// strip cannot claim a style the bubbles are not showing.
				else if (picking === 'colourB') apply({ colourB: clean, preset: '' }, true)
				else apply({ colour: clean, preset: '' }, true)
			},
			onPick: hex => {
				const clean = normaliseHex(hex)
				if (!clean) return
				if (picking === 'border') apply({ borderColour: clean })
				else if (picking === 'colourB') apply({ colourB: clean, preset: '' })
				else apply({ colour: clean, preset: '' })
			},
			onClose: () => setPicking(null),
		}),
	)
	} catch (error) {
		const message = String((error as any)?.message ?? error)
		once('settings draw failed', `settings: could not draw: ${message}`)
		return React.createElement(
			View,
			{ style: st.page },
			React.createElement(Text, { style: st.title }, 'test'),
			React.createElement(
				Text,
				{ style: st.hint },
				`The screen could not be drawn: ${message}`,
			),
		)
	} finally {
		// Counted whether or not the build threw: a screen that fails to draw still cost
		// the gesture its time.
		gesture.builds += 1
		gesture.buildMs += Date.now() - buildStart
		gesture.units += unitsNew
	}
	}, [current, picking, page])

	// Drawn on every draw of the screen, not cached: the window it builds comes from
	// where the list is scrolled, and a cached tree would freeze it.
	if (page === 'text') {
		return React.createElement(TextColourPage, { onBack: closeTextPage })
	}

	if (page === 'flags') {
		return React.createElement(FlagPicker, {
			selected: current.flag,
			onBack: closeFlagPicker,
		})
	}

	return screen
}

/* ----------------------------------------------------------------- style --- */

const st = styles({
	page: { flex: 1, backgroundColor: C.page },
	pageContent: { paddingHorizontal: 16, paddingBottom: 40 },
	title: { color: C.text, fontSize: 22, fontWeight: '700', marginTop: 8, marginBottom: 10 },
	backRow: { paddingVertical: 10 },
	back: { color: C.muted, fontSize: 15 },
	section: {
		color: C.muted,
		fontSize: 12,
		fontWeight: '600',
		marginTop: 14,
		marginBottom: 6,
	},
	card: { backgroundColor: C.card, borderRadius: 12, overflow: 'hidden' },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderTopWidth: StyleSheet.hairlineWidth ?? 1,
		borderTopColor: C.line,
		gap: 12,
	},
	rowFirst: { borderTopWidth: 0 },
	rowRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	label: { color: C.text, fontSize: 15 },
	value: { color: C.text, fontSize: 13 },
	hint: { color: C.muted, fontSize: 12, marginTop: 2 },
	hex: { color: C.muted, fontSize: 12.5 },
	swatch: { width: 22, height: 22, borderRadius: 11 },
	wheelButton: {
		width: 22,
		height: 22,
		borderRadius: 11,
		borderWidth: 2,
		borderColor: '#FFFFFF',
		backgroundColor: C.card,
	},
	toggleMark: { color: C.accent, fontSize: 17 },
	seg: { flexDirection: 'row', backgroundColor: '#0C0D0F', borderRadius: 10, padding: 3, gap: 4 },
	segFill: { alignSelf: 'stretch' },
	segCellFill: { flex: 1, alignItems: 'center' },
	segCell: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
	segCellOn: { backgroundColor: C.pillOn },
	segText: { color: '#A9ADB4', fontSize: 12.5 },
	segTextOn: { color: '#FFFFFF', fontWeight: '600' },
	mini: {
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderTopWidth: StyleSheet.hairlineWidth ?? 1,
		borderTopColor: C.line,
	},
	miniHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	miniRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	track: { height: 22, justifyContent: 'center', marginTop: 6 },
	fill: { position: 'absolute', height: 6, borderRadius: 3, backgroundColor: C.accent },
	thumb: {
		position: 'absolute',
		width: 16,
		height: 16,
		borderRadius: 8,
		backgroundColor: '#FFFFFF',
		marginLeft: -8,
	},
	presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingVertical: 4 },
	bubblePicture: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
	endSwatch: {
		width: 26,
		height: 26,
		borderRadius: 13,
		borderWidth: 2,
		borderColor: 'transparent',
	},
	// The ring marks the end the wheel is editing, and it is a border colour rather
	// than a wider border so nothing on the row moves when it moves.
	endRing: { borderColor: C.text },
	blendBar: { width: 34, height: 10, borderRadius: 5, overflow: 'hidden' },
	addEnd: {
		width: 26,
		height: 26,
		borderRadius: 13,
		borderWidth: 1,
		borderStyle: 'dashed',
		borderColor: '#4A4D54',
		alignItems: 'center',
		justifyContent: 'center',
	},
	addEndText: { color: C.muted, fontSize: 15, lineHeight: 17 },
	imageInput: {
		flex: 1,
		backgroundColor: C.line,
		borderRadius: 8,
		paddingHorizontal: 10,
		paddingVertical: 8,
		color: C.text,
		fontSize: 12,
	},
	pictureBlock: {
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderTopWidth: StyleSheet.hairlineWidth ?? 1,
		borderTopColor: C.line,
	},
	pictureHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	// Small on purpose: the preview used to be the pill at full size, which pushed the
	// Set button past the bottom of the screen.
	pictureThumbBox: {
		width: 34,
		height: 34,
		borderRadius: 9,
		backgroundColor: '#0C0D0F',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	pictureThumb: { width: 34, height: 34 },
	pictureThumbNone: { color: C.muted, fontSize: 10 },
	pictureInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
	setButton: {
		paddingHorizontal: 16,
		paddingVertical: 8,
		borderRadius: 8,
		backgroundColor: C.accent,
	},
	setText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
	pictureNote: {
		color: '#F0B232',
		fontSize: 12,
		paddingHorizontal: 14,
		paddingBottom: 10,
		marginTop: -2,
	},
	clearButton: { paddingHorizontal: 4, paddingVertical: 8 },
	clearText: { color: C.muted, fontSize: 13 },
	presetStrip: { marginHorizontal: -4, marginBottom: 6 },
	presetRow: { gap: 10, paddingHorizontal: 4, paddingVertical: 2 },
	presetChip: { alignItems: 'center', width: 60, gap: 4 },
	presetSwatch: {
		width: 40,
		height: 40,
		borderRadius: 13,
		overflow: 'hidden',
		borderWidth: 2,
		borderColor: 'transparent',
	},
	gradientFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
	// The gradient and the drawn style together, faded as one layer: a band that is
	// itself translucent composites with its neighbours and comes out opaque.
	fillLayers: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
	swatchBox: { width: 40, height: 40 },
	presetRing: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		bottom: 0,
		borderRadius: 13,
		borderWidth: 2,
		borderColor: C.text,
	},
	swatchFlat: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
	swatchPattern: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' },
	presetName: { color: C.muted, fontSize: 9.5 },
	bandFoot: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		height: 7,
		flexDirection: 'row',
	},
	pattern: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' },
	// Clipped, like every other card here: a card that can be drawn outside itself is a
	// card whose decoration lands on the rows below it.
	previewCard: {
		backgroundColor: C.card,
		borderRadius: 14,
		padding: 10,
		gap: 8,
		overflow: 'hidden',
	},
	previewRow: { flexDirection: 'row', gap: 8 },
	previewHead: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
	previewName: { color: C.text, fontSize: 11.5, fontWeight: '600' },
	previewTime: { color: C.muted, fontSize: 9.5 },
	previewText: { color: C.text, fontSize: 11.5, flexShrink: 1 },
	avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
	pressRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	copyRow: {
		backgroundColor: C.card,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 14,
		marginTop: 14,
	},
	// The country row and the text colour row are cards of their own, the shape Copy log
	// has: one plain row, the flag and the country it stands for on it.
	flagRow: {
		backgroundColor: C.card,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 14,
		marginTop: 14,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	flagThumbSmall: { width: 26, height: 18, borderRadius: 2 },
	flagValue: { color: C.muted, fontSize: 13, marginLeft: 'auto' },
	// The two ends of the text gradient, side by side at the end of the row.
	swatchPair: { flexDirection: 'row', gap: 6, marginLeft: 'auto' },
	// A pair that is stored but not painted.
	swatchOff: { opacity: 0.35 },
	swatchSmall: {
		width: 18,
		height: 18,
		borderRadius: 9,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.18)',
	},
	// The same circle with nothing set in it yet.
	swatchOpen: {
		width: 22,
		height: 22,
		borderRadius: 11,
		borderWidth: 2,
		borderColor: C.line,
	},
	// A flag row: the thumbnail on the left, the name beside it. Flags are wider than
	// they are tall, so the box is 30 by 22 and the flag fits inside it.
	flagLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
	flagThumb: { width: 30, height: 22, borderRadius: 3 },
	search: {
		backgroundColor: C.card,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		color: C.text,
		fontSize: 14,
		marginTop: 10,
	},
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
	sheet: {
		backgroundColor: C.card,
		borderTopLeftRadius: 18,
		borderTopRightRadius: 18,
		padding: 16,
		gap: 12,
	},
	sheetTitle: { color: C.text, fontSize: 17, fontWeight: '600' },
	sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	sheetHex: { color: C.muted, fontSize: 13, flex: 1 },
	done: { backgroundColor: C.pillOn, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8 },
	doneText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
	quickRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
})

export { DEFAULTS }
