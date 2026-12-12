import { useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import { paletteKey, type Palette } from './theme'

/**
 * A looping picture of the gesture: a row is held, lifts with a shadow, a
 * dashed space opens where it will land, it drops, and the order is saved.
 *
 * Every animated piece is a plain identifier, never a member expression in
 * JSX: Discord's plugin build rewrites react-native imports and mangled the
 * dotted animated-view tag into something undefined, which crashed 1.0.5.
 */

const AnimatedView = Animated.View

const ROW_H = 36
const GAP = 6
const STEP = ROW_H + GAP
const HEIGHT = STEP * 3 + 26

export default function Guide(props: { palette: Palette }) {
	const C = props.palette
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
					useNativeDriver: false,
				}),
				Animated.delay(520),
				Animated.timing(t, {
					toValue: 0.65,
					duration: 700,
					easing: Easing.inOut(Easing.quad),
					useNativeDriver: false,
				}),
				Animated.delay(360),
				Animated.timing(t, {
					toValue: 1,
					duration: 380,
					easing: Easing.out(Easing.quad),
					useNativeDriver: false,
				}),
				Animated.delay(1200),
				Animated.timing(t, {
					toValue: 0,
					duration: 200,
					useNativeDriver: false,
				}),
			]),
		)

		loop.start()

		return () => {
			// Stopping the loop and putting the value back before the view goes
			// away is what keeps a dismiss from leaving animation work running
			// against a component that is no longer there.
			try {
				loop.stop()
				t.stopAnimation()
				t.setValue(0)
			} catch {}
		}
	}, [t])

	// 0 is resting, 1 is held.
	const held = t.interpolate({
		inputRange: [0, 0.3, 0.88, 0.95],
		outputRange: [0, 1, 1, 0],
		extrapolate: 'clamp',
	})
	const landed = t.interpolate({
		inputRange: [0, 0.85, 0.95, 1],
		outputRange: [0, 0, 1, 1],
		extrapolate: 'clamp',
	})
	const slide = t.interpolate({
		inputRange: [0, 0.3, 0.65],
		outputRange: [0, 0, STEP * 2],
		extrapolate: 'clamp',
	})
	const target = t.interpolate({
		inputRange: [0, 0.3, 0.65, 0.88, 0.95],
		outputRange: [0, 0, 1, 1, 0],
		extrapolate: 'clamp',
	})
	const saved = t.interpolate({
		inputRange: [0, 0.9, 0.96, 1],
		outputRange: [0, 0, 1, 1],
		extrapolate: 'clamp',
	})
	const scale = held.interpolate({
		inputRange: [0, 1],
		outputRange: [1, 1.04],
	})

	return (
		<View style={styles.frame}>
			<AnimatedView style={[styles.slot, styles.origin, { opacity: held }]} />

			<AnimatedView style={[styles.row, { top: STEP, opacity: 1 }]}>
				<Text style={styles.rowText}>Valenced</Text>
			</AnimatedView>

			<AnimatedView
				style={[styles.slot, styles.target, { top: STEP * 2, opacity: target }]}
			/>

			<AnimatedView
				style={[
					styles.row,
					styles.landed,
					{ top: STEP * 2, opacity: landed },
				]}
			>
				<Text style={styles.rowText}>Nitro</Text>
			</AnimatedView>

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
			marginTop: 10,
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
			backgroundColor: C.card,
			borderWidth: 1,
			borderColor: C.line,
			shadowColor: '#000',
			shadowOpacity: 0.45,
			shadowRadius: 8,
			shadowOffset: { width: 0, height: 4 },
			elevation: 6,
		},
		landed: { backgroundColor: C.header },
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
		origin: { top: 0 },
		target: { borderColor: C.blue },
		saved: {
			position: 'absolute',
			left: 8,
			right: 8,
			bottom: 6,
			alignItems: 'center',
		},
		savedText: { color: C.green, fontSize: 12, fontWeight: '700' },
	})
