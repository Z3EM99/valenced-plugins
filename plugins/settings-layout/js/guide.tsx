import { useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import { discordPalette, paletteKey, type Palette } from './theme'

/**
 * A looping picture of the gesture: a row is held, lifts with a shadow, a
 * dashed space opens where it will land, it drops, and the order is saved.
 * Drawn with the animation library that ships with the app, so it costs a few
 * hundred bytes instead of a video file.
 */

/**
 * Discord's plugin build rewrites react-native imports to `valenced.react...`
 * and gets a member-expression JSX tag wrong: Animated.View in JSX came out as
 * `Animated.valenced.react...View`, which is undefined at render. Aliasing it
 * to a plain identifier keeps the tag a name the rewrite can handle.
 */
const AnimatedView = Animated.View

const ROW_H = 36
const GAP = 6
const STEP = ROW_H + GAP
const HEIGHT = STEP * 3 + 26


export default function Guide() {
	const C = discordPalette()
	const styles = useMemo(() => makeStyles(C), [paletteKey(C)])
	const t = useRef(new Animated.Value(0)).current

	useEffect(() => {
		const loop = Animated.loop(
			Animated.sequence([
				Animated.delay(600),
				Animated.timing(t, {
					toValue: 0.3,
					duration: 520,
					easing: Easing.out(Easing.quad),
					useNativeDriver: true,
				}),
				Animated.delay(520),
				Animated.timing(t, {
					toValue: 0.65,
					duration: 700,
					easing: Easing.inOut(Easing.quad),
					useNativeDriver: true,
				}),
				Animated.delay(360),
				Animated.timing(t, {
					toValue: 1,
					duration: 380,
					easing: Easing.out(Easing.quad),
					useNativeDriver: true,
				}),
				Animated.delay(1200),
				Animated.timing(t, {
					toValue: 0,
					duration: 200,
					useNativeDriver: true,
				}),
			]),
		)

		loop.start()
		return () => loop.stop()
	}, [t])

	// How far the row is off its place: 0 is resting, 1 is held.
	const held = t.interpolate({
		inputRange: [0, 0.3, 0.9, 1],
		outputRange: [0, 1, 1, 0],
		extrapolate: 'clamp',
	})
	const slide = t.interpolate({
		inputRange: [0.3, 0.65],
		outputRange: [0, STEP * 2],
		extrapolate: 'clamp',
	})
	const scale = held.interpolate({
		inputRange: [0, 1],
		outputRange: [1, 1.04],
	})
	const drop = t.interpolate({
		inputRange: [0.3, 0.65, 0.95, 1],
		outputRange: [0, 1, 1, 0],
		extrapolate: 'clamp',
	})
	const saved = t.interpolate({
		inputRange: [0.92, 0.98, 1],
		outputRange: [0, 1, 0],
		extrapolate: 'clamp',
	})

	return (
		<View style={styles.frame}>
			<View style={[styles.slot, { top: 0 }]} />

			<View style={[styles.row, { top: STEP }]}>
				<Text style={styles.rowText}>Valenced</Text>
			</View>

			<AnimatedView style={[styles.slot, styles.target, { top: STEP * 2, opacity: drop }]} />

			<AnimatedView
				style={[
					styles.row,
					styles.held,
					{
						top: 0,
						transform: [{ translateY: slide }, { scale }],
						opacity: held,
					},
				]}
			>
				<Text style={styles.rowText}>Nitro</Text>
				<AnimatedView style={[styles.finger, { opacity: held }]} />
			</AnimatedView>

			<AnimatedView style={[styles.saved, { opacity: saved }]}>
				<Text style={styles.savedText}>Layout saved</Text>
			</AnimatedView>
		</View>
	)
}

const makeStyles = (C: Palette) =>
	StyleSheet.create({
	frame: {
		height: HEIGHT,
		backgroundColor: C.card,
		borderRadius: 10,
		borderWidth: 1,
		borderColor: C.line,
		paddingHorizontal: 8,
		marginTop: 8,
	},
	row: {
		position: 'absolute',
		left: 8,
		right: 8,
		height: ROW_H,
		borderRadius: 8,
		backgroundColor: C.header,
		justifyContent: 'center',
		paddingHorizontal: 12,
	},
	held: {
		backgroundColor: C.lift,
		shadowColor: '#000',
		shadowOpacity: 0.45,
		shadowRadius: 8,
		shadowOffset: { width: 0, height: 4 },
		elevation: 6,
	},
	rowText: { color: C.text, fontSize: 14 },
	slot: {
		position: 'absolute',
		left: 8,
		right: 8,
		height: ROW_H,
		borderRadius: 8,
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: C.line,
	},
	target: { borderColor: C.blue },
	finger: {
		position: 'absolute',
		right: 10,
		width: 16,
		height: 16,
		borderRadius: 8,
		backgroundColor: C.muted,
		opacity: 0.8,
	},
	saved: {
		position: 'absolute',
		left: 8,
		right: 8,
		bottom: 6,
		alignItems: 'center',
	},
	savedText: {
		color: C.green,
		fontSize: 12,
		fontWeight: '700',
	},
})
