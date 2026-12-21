import { React, ReactNative } from '@valenced/react'
import { GRAIN, MARK } from './assets'
import { boxWidth, resolveLayout } from './layout'
import { cutFor, shapeCorners, svgParts } from './shapes'

/** Counts draws, so every clip path gets a name of its own. */
let shapeSeq = 0
import type { Boxes } from './layout'
import { isTextKind, pieces } from './store'
import type { Item, Piece as PieceName, Settings } from './store'
import type { Theme } from './themes'

/**
 * The sign-in screen as the plugin draws it.
 *
 * Nothing here is Discord's: the sky, the logo, the words and the two buttons
 * are all ours, laid where the user put them. The buttons hand over to
 * Discord's own sign-in screens, so the signing in is still Discord's.
 *
 * Every piece is measured once it is drawn, and `layout.ts` turns those
 * measurements into places, so a piece that grows wraps, pushes what is below
 * it, and never leaves the phone or lands on a neighbour.
 */

const { View, Text, Pressable, Image, StyleSheet, useWindowDimensions } = ReactNative as any

const MARK_RATIO = 0.765625

/** How far the whole-screen layers reach past their box, to cover a seam. */
const BLEED = 64

export interface Editing {
	selected: PieceName | null
	handlers: Record<string, any>
	/** Hands the editor the boxes it drew, so a drag can be kept inside the phone. */
	sink?: (boxes: Boxes) => void
	/** Told how much the block had to shrink to fit, so the editor can say so. */
	onFit?: (fit: number) => void
}

function skyStyles(theme: Theme, settings: Settings): any[] {
	const dim = Math.max(0, Math.min(1, settings.darkness / 100))
	const lift = Math.max(0, Math.min(1, settings.brightness / 100))
	const wash = dim > 0.5 ? '#000000' : '#ffffff'
	return [
		StyleSheet.absoluteFill,
		// A bleed: the sky reaches past the box it is drawn in, so a parent's
		// padding or a safe-area inset cannot leave a seam at the screen edge.
		{ left: -BLEED, right: -BLEED, top: -BLEED, bottom: -BLEED },
		// A colour of the screen's own, when he set one, is what the sky sits on.
		{ backgroundColor: settings.screenBg || theme.base, experimental_backgroundImage: theme.sky },
		{
			...StyleSheet.absoluteFillObject,
			backgroundColor: wash,
			opacity: Math.abs(dim - 0.5) * 0.55 + (1 - lift) * 0.06,
		},
	]
}

/** One piece, drawn where the layout put it, framed by the editor when picked. */
function Piece({
	box,
	name,
	editing,
	onHeight,
	opacity,
	children,
}: {
	box: any
	name: PieceName
	editing?: Editing
	onHeight: (name: PieceName, height: number) => void
	/** How solid this piece is drawn, 0 to 1. Every piece carries one. */
	opacity?: number
	children: any
}) {
	if (!box) return null
	const on = editing?.selected === name
	return (
		<View
			{...(editing ? editing.handlers[name] : {})}
			style={{
				position: 'absolute',
				left: box.cx - box.width / 2,
				top: box.cy - box.height / 2,
				width: box.width,
				transform: [{ scale: box.scale ?? 1 }],
			}}
			onLayout={(event: any) => onHeight(name, event.nativeEvent.layout.height)}
		>
			{editing ? (
				<View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: -7,
						right: -7,
						top: -7,
						bottom: -7,
						borderWidth: on ? 2 : 1,
						borderColor: on ? '#3E7BFA' : 'rgba(255,255,255,0.22)',
						borderStyle: on ? 'solid' : 'dashed',
						borderRadius: 8,
						backgroundColor: on ? 'rgba(62,123,250,0.10)' : 'transparent',
					}}
				/>
			) : null}
			<View style={{ width: '100%', opacity: clamp01(opacity ?? 1) }}>{children}</View>
		</View>
	)
}

/** Opacity as the screen takes it: 0 to 1, never a value React Native refuses. */
function clamp01(value: number): number {
	if (!Number.isFinite(value)) return 1
	return Math.max(0, Math.min(1, value))
}

export function LookScreen({
	theme,
	settings,
	onLogin,
	onRegister,
	editing,
	frame,
	bare,
}: {
	theme: Theme
	settings: Settings
	onLogin: () => void
	onRegister: () => void
	editing?: Editing
	/** The box the screen is drawn in. The editor measures its own, so a frame
	 *  drawn over a piece uses exactly the numbers the piece was placed with. */
	frame?: { width: number; height: number }
	/** Draw only the pieces he placed: no sky, no picture, no frame. */
	bare?: boolean
}) {
	const window = useWindowDimensions()
	const width = frame?.width ?? window.width
	const height = frame?.height ?? window.height
	const layout = settings.layout
	const grain = Math.max(0, Math.min(1, settings.grain / 100)) * theme.grain * 3

	const [measured, setMeasured] = React.useState<Record<string, number>>({})
	const [widest, setWidest] = React.useState<Record<string, number>>({})

	// A word is never cut in half. Each text is measured once for its widest
	// word, and when that word is wider than the piece's box the text is drawn
	// smaller until it fits, so the lines break between words only.
	const onWidest = (name: PieceName, w: number) => {
		const rounded = Math.round(w * 2) / 2
		setWidest((was) => (Math.abs((was[name] ?? -1) - rounded) < 0.5 ? was : { ...was, [name]: rounded }))
	}
	const sizeOf = (key: PieceName) => {
		const item = layout[key]
		// A hair of room kept back: a word that fits to the last pixel still
		// breaks on a phone, and a broken word is worse than a smaller one.
		const room = boxWidth(item.w, width) * 0.97
		const word = widest[key]
		if (!word || room <= 0 || word <= room) return item.size
		return Math.max(6, Math.round(((item.size * room) / word) * 10) / 10)
	}
	const onHeight = (name: PieceName, h: number) => {
		const rounded = Math.round(h * 2) / 2
		setMeasured((was) => (Math.abs((was[name] ?? -1) - rounded) < 0.5 ? was : { ...was, [name]: rounded }))
	}

	const { box, fit } = resolveLayout(layout, width, height, measured, editing?.selected ?? null)
	for (const key of Object.keys(box)) box[key].scale = fit
	if (editing?.sink) editing.sink(box)
	React.useEffect(() => {
		editing?.onFit?.(fit)
	}, [fit])

	/**
	 * One piece, drawn by what it is rather than by what it is called: the five
	 * the plugin starts with and anything he adds go through here the same way.
	 */
	/**
	 * The box he shapes: a widget's own frame. The five built-ins keep their
	 * theme styling and never come through here.
	 */
	const frameOf = (item: Item) => ({
		height: item.h,
		borderRadius: item.radius ?? 0,
		backgroundColor: item.bg && item.bg !== 'none' ? item.bg : 'transparent',
		borderWidth: item.borderWidth ?? 0,
		borderColor: item.border || 'transparent',
		alignItems: 'center' as const,
		justifyContent: 'center' as const,
		overflow: 'hidden' as const,
	})

	/**
	 * One piece, drawn by what it is rather than by what it is called: the five
	 * the plugin starts with and anything he adds go through here the same way.
	 */
	const drawPiece = (key: PieceName, item: Item) => {
		const words = item.text ?? ''

		if (item.kind === 'image') {
			return (
				<View style={[frameOf(item), { width: '100%' }]}>
					{item.image ? (
						<Image source={{ uri: item.image }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
					) : editing ? (
						<Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12 }}>Paste an image link</Text>
					) : null}
				</View>
			)
		}

		if (item.kind === 'logo') {
			const edge = item.size
			const inside = item.image ? (
				<Image
					source={{ uri: item.image }}
					style={{ width: edge, height: edge, alignSelf: 'center' }}
					resizeMode="contain"
				/>
			) : (
				<Image
					source={{ uri: MARK }}
					// The mark is drawn white and tinted: `||`, not `??`, so a colour
					// field he cleared falls back to white rather than to nothing.
					style={{ width: edge, height: edge * MARK_RATIO, alignSelf: 'center', tintColor: item.colour || '#ffffff' }}
					resizeMode="contain"
				/>
			)
			// The logo is always a square box that clips what it holds, so the shape
			// cuts the mark, his own picture or a GIF the same way. The plate under
			// it is the piece's fill, and nothing set is no plate, not no box.
			const shape = item.shape ?? 'square'
			// The corner radius and the shape are both his to set. The shape gives
			// the outline and the radius rounds the corners of that outline; with no
			// shape picked the radius rounds the box itself, as it always did.
			const radius = Math.max(0, Math.round(item.radius ?? 0))
			const plate = item.bg && item.bg !== 'none' ? item.bg : 'transparent'
			const picture = item.image || MARK

			// The shapes no corner radius can make are cut with their own outline, and
			// that needs the app's SVG parts. Circle, rounded square and leaf need
			// nothing but corners and never come through here.
			const cut = cutFor(shape, edge, radius)
			const svg = cut ? svgParts() : null
			if (svg) {
				const Svg = svg.Svg
				const Path = svg.Path
				const Defs = svg.Defs
				const ClipPath = svg.ClipPath
				const SvgImage = svg.Image ?? svg.SvgImage
				const Rect = svg.Rect
				// A fresh id per draw: a clip path is looked up by name across the
				// whole document, so a second logo on screen would otherwise be cut
				// with the first one's shape.
				const id = `login-look-shape-${key}-${(shapeSeq += 1)}`
				if (SvgImage) {
					return (
						<View style={{ width: edge, height: edge, alignSelf: 'center' }}>
							<Svg width={edge} height={edge}>
								<Defs>
									<ClipPath id={id}>
										<Path d={cut} />
									</ClipPath>
								</Defs>
								{Rect && plate !== 'transparent' ? <Rect x={0} y={0} width={edge} height={edge} fill={plate} clipPath={`url(#${id})`} /> : null}
								{settings.logoBackground ? (
									<SvgImage href={{ uri: settings.logoBackground }} x={0} y={0} width={edge} height={edge} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
								) : null}
								<SvgImage href={{ uri: picture }} x={0} y={0} width={edge} height={edge} preserveAspectRatio="xMidYMid meet" clipPath={`url(#${id})`} />
							</Svg>
						</View>
					)
				}
			}

			return (
				<View
					style={{
						width: edge,
						height: edge,
						alignSelf: 'center',
						...(shape === 'square' ? { borderRadius: radius } : shapeCorners(shape, edge)),
						// A plate to shape: the mark and a picture of his own both sit on
						// it, so a shape has an edge to cut.
						backgroundColor: plate,
						overflow: 'hidden',
						alignItems: 'center',
						justifyContent: 'center',
					}}
				>
					{settings.logoBackground ? (
						<Image
							source={{ uri: settings.logoBackground }}
							// Behind the mark and clipped to the piece's own box: cover fills
							// the box, and the box's shape cuts the corners.
							style={StyleSheet.absoluteFillObject}
							resizeMode="cover"
						/>
					) : null}
					{inside}
				</View>
			)
		}

		if (item.kind === 'button') {
			const mine = item.action === 'login'
			const fill = item.bg && item.bg !== 'none' ? item.bg : mine ? theme.loginBackground : theme.registerBackground
			// A gradient is not a colour: `backgroundColor` drops it silently, which
			// leaves a dark label sitting on nothing at all. The sky already shows
			// how this build takes one, so the fill goes the same way.
			const gradient = /gradient\(/i.test(String(fill))
			// Under the gradient, the first colour it names: if a phone ever ignores
			// the gradient, the button is still a solid champagne (or platinum)
			// instead of nothing, and the label keeps its contrast.
			const flat = (() => {
				const found = /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)/.exec(String(fill))
				return found ? found[0] : 'transparent'
			})()
			return (
				<Pressable
					onPress={editing ? undefined : mine ? onLogin : onRegister}
					style={{
						height: item.size * 3.4,
						borderRadius: item.radius ?? 14,
						...(gradient ? { experimental_backgroundImage: fill, backgroundColor: flat } : { backgroundColor: fill }),
						borderWidth: 1,
						borderColor: mine ? theme.loginBorder : theme.registerBorder,
						alignItems: 'center',
						justifyContent: 'center',
					}}
				>
					<Text
						style={{
							// `||`, not `??`: a colour field he typed in and cleared is
							// stored as an empty string, which draws as nothing at all.
							color: item.colour || (mine ? theme.loginColour : theme.registerColour),
							fontSize: sizeOf(key),
							fontFamily: item.font,
						}}
					>
						{words || (mine ? 'Log In' : 'Register')}
					</Text>
				</Pressable>
			)
		}

		const heading = item.kind === 'heading'
		const text = (
			<Text
				style={{
					width: '100%',
					textAlign: 'center',
					color: item.colour || (heading ? theme.headingColour : item.kind === 'text' ? '#ffffff' : theme.subColour),
					fontSize: sizeOf(key),
					lineHeight: heading ? undefined : sizeOf(key) * 1.5,
					fontWeight: heading ? '900' : 'normal',
					letterSpacing: item.letter ?? (heading ? 1.6 : 0),
					fontFamily: item.font,
				}}
			>
				{words}
			</Text>
		)

		// A line of his own is a box he shapes, with words inside it.
		if (item.kind === 'text') return <View style={[frameOf(item), { width: '100%', paddingHorizontal: 6 }]}>{text}</View>
		return text
	}

	return (
		<View style={[{ flex: 1 }, bare ? null : { backgroundColor: settings.screenBg || theme.base }]} pointerEvents={bare ? 'box-none' : 'auto'}>
			{bare ? null : <View style={skyStyles(theme, settings)} />}

			{!bare && settings.photo ? (
				// Edge to edge and behind everything: no inset, no border, no radius of
				// its own, and a bleed so a padded parent cannot show its seam. Cover
				// fills the screen instead of leaving bars at two of the edges.
				<Image
					source={{ uri: settings.photo }}
					style={[
						StyleSheet.absoluteFillObject,
						{
							left: -BLEED,
							top: -BLEED,
							// Explicit size as well as the insets: an Image given only insets
							// is sized from the picture on some renderers, which is how a
							// whole-screen picture ends up as a strip.
							width: width + BLEED * 2,
							height: height + BLEED * 2,
							opacity: Math.max(0, Math.min(1, settings.photoOpacity / 100)),
						},
					]}
					blurRadius={settings.photoBlur}
					resizeMode="cover"
				/>
			) : null}

			{/* His own background colour: under the picture and over it, at the
			    strength he set, so it is the backdrop with no picture and a blend
			    with one. */}
			{!bare && (settings.screenBg || settings.bg) ? (
				<View
					pointerEvents="none"
					style={[
						StyleSheet.absoluteFillObject,
						{
							left: -BLEED,
							right: -BLEED,
							top: -BLEED,
							bottom: -BLEED,
							backgroundColor: settings.screenBg || settings.bg,
							opacity: Math.max(0, Math.min(1, (settings.bgStrength ?? 100) / 100)),
						},
					]}
				/>
			) : null}

			{!bare && grain > 0.01 ? (
				<Image
					source={{ uri: GRAIN }}
					style={[StyleSheet.absoluteFillObject, { opacity: grain }]}
					resizeMode="repeat"
				/>
			) : null}

			{!bare && theme.frame && !settings.photo ? (
				<View
					pointerEvents="none"
					style={{ position: 'absolute', left: 14, right: 14, top: 14, bottom: 14, borderRadius: 22, borderWidth: 1, borderColor: theme.frame }}
				/>
			) : null}

			{!bare && theme.innerFrame && !settings.photo ? (
				<View
					pointerEvents="none"
					style={{ position: 'absolute', left: 20, right: 20, top: 20, bottom: 20, borderRadius: 18, borderWidth: 1, borderColor: theme.innerFrame }}
				/>
			) : null}

			{!bare && theme.brackets ? (
				<>
					<View pointerEvents="none" style={{ position: 'absolute', left: 22, top: 56, width: 34, height: 34, borderLeftWidth: 1, borderTopWidth: 1, borderColor: 'rgba(220,228,240,.28)' }} />
					<View pointerEvents="none" style={{ position: 'absolute', right: 22, top: 56, width: 34, height: 34, borderRightWidth: 1, borderTopWidth: 1, borderColor: 'rgba(220,228,240,.28)' }} />
				</>
			) : null}

			<View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 4000, height: 1, opacity: 0 }}>
				{pieces(layout).filter((key) => isTextKind(layout[key].kind)).map((key) => {
					const item = layout[key]
					const words = String(item.text ?? '').split(/\s+/).filter(Boolean)
					return (
						<Text
							key={key}
							onLayout={(event: any) => onWidest(key, event.nativeEvent.layout.width)}
							style={{
								alignSelf: 'flex-start',
								fontSize: item.size,
								fontFamily: item.font,
								fontWeight: key === 'heading' ? '900' : 'normal',
								letterSpacing: item.letter ?? 0,
							}}
						>
							{words.join('\n')}
						</Text>
					)
				})}
			</View>

			{/* Everything the user placed, drawn as one block so that a screen too
			    small for it can take the whole arrangement down a size. */}
			<View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} pointerEvents={bare ? 'box-none' : 'auto'}>
				{pieces(layout).map((key) => {
					const item = layout[key]
					return (
						<Piece key={key} box={box[key]} name={key} editing={editing} onHeight={onHeight} opacity={item.opacity}>
							{drawPiece(key, item)}
						</Piece>
					)
				})}

				{!bare && theme.rule && box.subtitle ? (
					<View
						pointerEvents="none"
						style={{
							position: 'absolute',
							left: '40%',
							right: '40%',
							top: box.subtitle.cy + (box.subtitle.height / 2) * fit + 6,
							height: 1,
							backgroundColor: theme.rule,
						}}
					/>
				) : null}
			</View>
		</View>
	)
}
