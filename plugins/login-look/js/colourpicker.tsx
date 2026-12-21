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
	const start = hexToHsl(value)
	// Brightness opens on the colour he already has. With nothing set there is no
	// colour to read, so it opens at 50, the number Custom Text Color uses for the
	// colour itself, rather than at the top of the range where the wheel washes out.
	const opened = own ? Math.round(start.light) : 50
	const [hue, setHue] = React.useState(start.hue)
	const [sat, setSat] = React.useState(start.sat)
	const [light, setLight] = React.useState(opened)
	const [sheetWidth, setSheetWidth] = React.useState(0)
	const latest = React.useRef({ hue: start.hue, sat: start.sat, light: opened })
	latest.current = { hue, sat, light }

	const size = wheelSize(sheetWidth, window.width, window.height)
	const radius = size / 2

	// The ring is moved through two animated values, the way Custom Text Color
	// moves its own: a drag writes a position and nothing else. No redraw of the
	// wheel, no settings write, no render queued per touch event, so a slow phone
	// keeps up and the finger and the ring stay together. State follows once, when
	// the finger lifts.
	const ringX = React.useRef(new Animated.Value(0)).current
	const ringY = React.useRef(new Animated.Value(0)).current

	const place = (nextHue: number, nextSat: number) => {
		if (!size || !Number.isFinite(nextHue) || !Number.isFinite(nextSat)) return
		const radians = (nextHue * Math.PI) / 180
		// Kept just inside the rim, so the ring stays whole at full saturation and
		// a finger that runs past the edge leaves it sitting on the edge.
		const distance = Math.max(0, Math.min(radius - 11, radius * (Math.max(0, Math.min(100, nextSat)) / 100)))
		const x = radius + Math.cos(radians) * distance - 11
		const y = radius + Math.sin(radians) * distance - 11
		ringX.setValue(x)
		ringY.setValue(y)
	}

	const pick = (nextHue: number, nextSat: number, nextLight: number) => {
		setHue(nextHue)
		setSat(nextSat)
		setLight(nextLight)
		latest.current = { hue: nextHue, sat: nextSat, light: nextLight }
		onChange(hueHex(nextHue, nextSat, nextLight))
	}

	const dragTo = (x: number, y: number) => {
		if (!size || !Number.isFinite(x) || !Number.isFinite(y)) return
		const dx = x - radius
		const dy = y - radius
		const nextHue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
		// Past the rim is still a colour: saturation stops at 100, it never grows
		// without bound and never turns into a value the ring cannot draw.
		const nextSat = Math.min(100, (Math.hypot(dx, dy) / radius) * 100)
		latest.current = { hue: nextHue, sat: nextSat, light: latest.current.light }
		place(nextHue, nextSat)
	}

	const settle = () => {
		const now = latest.current
		setHue(now.hue)
		setSat(now.sat)
		place(now.hue, now.sat)
		onChange(hueHex(now.hue, now.sat, now.light))
	}

	// Claimed at the first touch and never given up: the sheet's scroll view must
	// not take the drag away when the finger runs past the wheel's own edge, which
	// is exactly where a wheel like this used to stop following the finger.
	const responder = React.useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onStartShouldSetPanResponderCapture: () => true,
			onMoveShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponderCapture: () => true,
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: (event: any) => dragTo(event.nativeEvent.locationX, event.nativeEvent.locationY),
			onPanResponderMove: (event: any) => dragTo(event.nativeEvent.locationX, event.nativeEvent.locationY),
			onPanResponderRelease: settle,
			onPanResponderTerminate: settle,
		}),
	).current

	// Where the ring starts: on the colour in use, once the wheel has a size.
	React.useEffect(() => {
		place(latest.current.hue, latest.current.sat)
	}, [size])

	const wash = wheelWash(light)

	return (
		<View onLayout={(event: any) => setSheetWidth(event.nativeEvent.layout.width)}>
			<View
				{...responder.panHandlers}
				accessibilityLabel="Colour wheel"
				style={{ alignSelf: 'center', marginTop: 6, width: size, height: size, borderRadius: radius, overflow: 'hidden' }}
			>
				<Image source={{ uri: WHEEL_URI }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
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
export function ColourButton({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (hex: string) => void }) {
	const [open, setOpen] = React.useState(false)
	const shown = value || fallback || '#3E7BFA'
	return (
		<View>
			<Pressable
				accessibilityLabel={label}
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
