import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { QUICK, hexToHsl, hueHex, readHex, wheelSize, wheelWash } from './colour'
import { WHEEL_URI } from './wheel'

/**
 * The colour control: a round swatch showing the colour in use, and a sheet that
 * opens on the wheel. Taken from Custom Text Color, the plugin he named, so both
 * plugins behave the same way: a ringed circle, a big wheel with the ring on the
 * colour in use, seven quick colours, a brightness slider and a box for a code.
 *
 * An empty value means "the theme's own", which is why the sheet offers a way
 * back to it rather than only colours.
 */

const { View, Text, Pressable, Image, TextInput, ScrollView, Modal, StyleSheet, PanResponder, useWindowDimensions, Animated } = ReactNative as any

const Slider = (props: any) => {
	const Real = (Design as any)?.Slider
	return Real ? <Real {...props} /> : null
}

/** The wheel picture, made once: a source object rebuilt on every render makes the
 *  app re-read a large data URI, which is exactly the kind of work a drag must not
 *  do. */
const WHEEL_SOURCE = { uri: WHEEL_URI }

const C = {
	sheet: '#2b2d31',
	text: '#ffffff',
	muted: '#8b8b92',
	line: 'rgba(255,255,255,0.08)',
	field: 'rgba(255,255,255,0.08)',
}

/** The wheel itself: hue around the rim, saturation from the middle out. */
function Wheel({ value, own, onChange }: { value: string; own: boolean; onChange: (hex: string) => void }) {
	const window = useWindowDimensions()
	const opening = hexToHsl(value)
	// Brightness opens on the colour he already has. With nothing set there is no
	// colour to read, so it opens at 50, the number Custom Text Color uses for the
	// colour itself, rather than at the top of the range where the wheel washes out.
	const opened = own ? Math.round(opening.light) : 50
	const [hue, setHue] = React.useState(opening.hue)
	const [sat, setSat] = React.useState(opening.sat)
	const [light, setLight] = React.useState(opened)
	const [sheetWidth, setSheetWidth] = React.useState(0)
	const latest = React.useRef({ hue: opening.hue, sat: opening.sat, light: opened })
	latest.current = { hue, sat, light }

	const size = wheelSize(sheetWidth, window.width, window.height)
	const radius = size / 2
	// The handlers are built once, so they must not close over the first render's
	// size: they read the wheel's measurements from here instead.
	const geom = React.useRef({ size: 0, radius: 0 })
	geom.current = { size, radius }

	/**
	 * The ring follows the finger without a single React render.
	 *
	 * The position is written straight onto the ring's own view, so a move costs
	 * one native update and nothing else: no state, no settings write, no redraw
	 * of the sheet or the preview behind it. The colour is worked out once, when
	 * the finger lifts.
	 *
	 * This is deliberately not the native driver. A native-driven Animated.event
	 * on a pan handler is not something this React Native build can run: it is the
	 * only thing that changed between the build that dragged and the build that
	 * crashed the moment the ring moved, and the supported shape for a pan is a
	 * direct view update, which is what this is.
	 */
	// Two values written straight to the ring's transform. No Animated.event and no
	// native driver: a native-driven pan is what crashed his build, and this writes
	// the same numbers with nothing but setValue, which every React Native build
	// runs. It costs one value write per move and no render at all.
	const ringX = React.useRef(new Animated.Value(0)).current
	const ringY = React.useRef(new Animated.Value(0)).current

	const moveRing = (x: number, y: number) => {
		if (!Number.isFinite(x) || !Number.isFinite(y)) return
		ringX.setValue(x)
		ringY.setValue(y)
	}

	/** A point in the wheel, from a hue and a saturation. */
	const pointFor = (nextHue: number, nextSat: number) => {
		const { radius } = geom.current
		const radians = (nextHue * Math.PI) / 180
		// Kept just inside the rim, so the ring stays whole at full saturation and
		// a finger that runs past the edge leaves it sitting on the edge.
		const distance = Math.max(0, Math.min(radius - 11, radius * (Math.max(0, Math.min(100, nextSat)) / 100)))
		return { x: radius + Math.cos(radians) * distance - 11, y: radius + Math.sin(radians) * distance - 11 }
	}

	/** The colour of a point in the wheel: hue from the angle, saturation from the
	 *  distance. Past the rim is still a colour, at full saturation. */
	const colourAt = (x: number, y: number) => {
		const { radius } = geom.current
		const dx = x + 11 - radius
		const dy = y + 11 - radius
		const nextHue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
		const nextSat = radius > 0 ? Math.min(100, (Math.hypot(dx, dy) / radius) * 100) : 0
		return { hue: Number.isFinite(nextHue) ? nextHue : 0, sat: Number.isFinite(nextSat) ? nextSat : 0 }
	}

	/** The brightness slider: the colour is the hue and saturation already chosen. */
	const pick = (nextHue: number, nextSat: number, nextLight: number) => {
		setHue(nextHue)
		setSat(nextSat)
		setLight(nextLight)
		latest.current = { hue: nextHue, sat: nextSat, light: nextLight }
		onChange(hueHex(nextHue, nextSat, nextLight))
	}

	/** A point kept inside the rim: the ring never leaves the circle, even when a
	 *  finger runs past the edge. */
	const insideRing = (x: number, y: number) => {
		const { radius } = geom.current
		if (!radius) return { x, y }
		const dx = x + 11 - radius
		const dy = y + 11 - radius
		const limit = Math.max(0, radius - 11)
		const distance = Math.hypot(dx, dy)
		if (!Number.isFinite(distance) || distance <= limit || distance === 0) return { x, y }
		const scale = limit / distance
		return { x: radius + dx * scale - 11, y: radius + dy * scale - 11 }
	}

	const settleAt = (x: number, y: number) => {
		const colour = colourAt(x, y)
		const point = pointFor(colour.hue, colour.sat)
		moveRing(point.x, point.y)
		setHue(colour.hue)
		setSat(colour.sat)
		latest.current = { hue: colour.hue, sat: colour.sat, light: latest.current.light }
		onChange(hueHex(colour.hue, colour.sat, latest.current.light))
	}

	// Built once. Rebuilding the responder on every render is how a drag ends up
	// with a handler from the render before the wheel had a size.
	const start = React.useRef({ x: 0, y: 0 })
	const responder = React.useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onStartShouldSetPanResponderCapture: () => true,
			onMoveShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponderCapture: () => true,
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: (event: any) => {
				const x = event?.nativeEvent?.locationX
				const y = event?.nativeEvent?.locationY
				if (!Number.isFinite(x) || !Number.isFinite(y)) return
				// The ring jumps to the finger, and the drag is measured from there.
				const colour = colourAt(x - 11, y - 11)
				const point = pointFor(colour.hue, colour.sat)
				start.current = { x: point.x, y: point.y }
				moveRing(point.x, point.y)
			},
			onPanResponderMove: (_event: any, gesture: any) => {
				// One view update, no render, no maths the phone has to keep. The point
				// is held inside the rim, so the ring never slips out of the circle.
				const spot = insideRing(start.current.x + (gesture?.dx ?? 0), start.current.y + (gesture?.dy ?? 0))
				moveRing(spot.x, spot.y)
			},
			onPanResponderRelease: (_event: any, gesture: any) => {
				settleAt(start.current.x + (gesture?.dx ?? 0), start.current.y + (gesture?.dy ?? 0))
			},
			onPanResponderTerminate: (_event: any, gesture: any) => {
				settleAt(start.current.x + (gesture?.dx ?? 0), start.current.y + (gesture?.dy ?? 0))
			},
		}),
	).current

	// Where the ring starts: on the colour in use, once the wheel has a size.
	React.useEffect(() => {
		if (!size) return
		const point = pointFor(latest.current.hue, latest.current.sat)
		moveRing(point.x, point.y)
	}, [size])

	const wash = wheelWash(light)

	return (
		<View onLayout={(event: any) => setSheetWidth(event.nativeEvent.layout.width)}>
			<View
				{...responder.panHandlers}
				accessibilityLabel="Colour wheel"
				style={{ alignSelf: 'center', marginTop: 6, width: size, height: size, borderRadius: radius, overflow: 'hidden' }}
			>
				<Image source={WHEEL_SOURCE} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
				{wash.opacity > 0 ? (
					<View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { borderRadius: radius, backgroundColor: wash.colour, opacity: wash.opacity }]} />
				) : null}
				{size ? (
					<Animated.View
						pointerEvents="none"
						style={{
							position: 'absolute',
							left: 0,
							top: 0,
							width: 22,
							height: 22,
							borderRadius: 11,
							borderWidth: 3,
							borderColor: '#ffffff',
							transform: [{ translateX: ringX }, { translateY: ringY }],
						}}
					/>
				) : null}
			</View>

			<View style={{ marginTop: 10, gap: 8 }}>
				<View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
					<Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>Brightness</Text>
					<Text style={{ color: C.muted, fontSize: 13 }}>{String(light)}</Text>
				</View>
				<Slider
					value={light}
					step={1}
					minimumValue={0}
					maximumValue={100}
					minValue={0}
					maxValue={100}
					accessibilityLabel="Brightness"
					onValueChange={(next: number) => pick(hue, sat, next)}
					onChange={(next: number) => pick(hue, sat, next)}
				/>
			</View>
		</View>
	)
}

/** The sheet over the page: wheel, quick colours, a code box and a way back. */
function ColourSheet({ open, value, fallback, onClose, onChange }: { open: boolean; value: string; fallback: string; onClose: () => void; onChange: (hex: string) => void }) {
	const shown = value || fallback || '#FFFFFF'
	const [draft, setDraft] = React.useState(shown)
	const [typing, setTyping] = React.useState(false)
	React.useEffect(() => {
		if (open) {
			setDraft(shown)
			setTyping(false)
		}
	}, [open])

	const apply = () => {
		const hex = readHex(draft)
		if (!hex) {
			setDraft(shown)
			return
		}
		onChange(hex)
		setTyping(false)
	}

	return (
		<Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
			<View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' }}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close colour" />
				<View style={{ backgroundColor: C.sheet, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 22, maxHeight: '86%' }}>
					<View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: '#5c5f66', marginBottom: 12 }} />
					<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
						<Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>Colour</Text>
						<Pressable onPress={onClose} accessibilityLabel="Done">
							<Text style={{ color: C.muted, fontSize: 15, fontWeight: '600' }}>Done</Text>
						</Pressable>
					</View>

					<ScrollView>
						{/* Rebuilt on each open, so it starts from the colour in use. */}
						{open ? <Wheel value={shown} own={Boolean(value)} onChange={onChange} /> : null}

						<View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
							{QUICK.map(([hex, name]) => (
								<Pressable
									key={hex}
									accessibilityLabel={name}
									onPress={() => onChange(hex)}
									style={{
										width: 34,
										height: 34,
										borderRadius: 17,
										backgroundColor: hex,
										borderWidth: 2,
										borderColor: hex.toUpperCase() === shown.toUpperCase() ? '#ffffff' : 'transparent',
									}}
								/>
							))}
						</View>

						{typing ? (
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
								<TextInput
									value={draft}
									onChangeText={setDraft}
									onSubmitEditing={apply}
									autoFocus
									autoCapitalize="characters"
									autoCorrect={false}
									maxLength={7}
									placeholder="#RRGGBB"
									placeholderTextColor="#8b8b92"
									style={{ flex: 1, color: C.text, backgroundColor: C.field, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }}
								/>
								<Pressable onPress={apply} accessibilityLabel="Apply colour code" style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.14)' }}>
									<Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>Apply</Text>
								</Pressable>
							</View>
						) : (
							<Pressable
								onPress={() => {
									setDraft(shown)
									setTyping(true)
								}}
								accessibilityLabel="Type a colour code"
								style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' }}
							>
								<Text style={{ color: C.text, fontSize: 13, fontWeight: '500' }}>Type a colour code</Text>
								<Text style={{ color: C.muted, fontSize: 13 }}>{shown}</Text>
							</Pressable>
						)}

						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
							<Text style={{ color: C.muted, fontSize: 13, fontWeight: '500' }}>Current colour</Text>
							<Text style={{ flex: 1, color: '#dbdee1', fontSize: 14 }}>{shown}</Text>
							<View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: shown }} />
						</View>

						<Pressable
							onPress={() => {
								onChange('')
								onClose()
							}}
							accessibilityLabel="Use the theme's own colour"
							style={{ marginTop: 12, paddingVertical: 12, alignItems: 'center', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' }}
						>
							<Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>Use the theme's own colour</Text>
						</Pressable>
					</ScrollView>
				</View>
			</View>
		</Modal>
	)
}

/** A round swatch showing the colour in use, which opens the sheet. */
export function ColourButton({ label, value, fallback, onChange, a11y }: { label: string; value: string; fallback: string; onChange: (hex: string) => void; a11y?: string }) {
	const [open, setOpen] = React.useState(false)
	const shown = value || fallback || '#3E7BFA'
	return (
		<View>
			<Pressable
				accessibilityLabel={a11y ?? label}
				onPress={() => setOpen(true)}
				style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 }}
			>
				<Text style={{ color: C.text, fontSize: 15 }}>{label}</Text>
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
					<Text style={{ color: C.muted, fontSize: 13 }}>{value || 'Theme'}</Text>
					<View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: shown, borderWidth: 2, borderColor: '#ffffff' }} />
				</View>
			</Pressable>
			<ColourSheet open={open} value={value} fallback={fallback} onClose={() => setOpen(false)} onChange={onChange} />
		</View>
	)
}
