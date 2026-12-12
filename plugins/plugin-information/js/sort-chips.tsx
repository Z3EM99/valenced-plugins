import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, Text, useWindowDimensions, View } from 'react-native'
import type { Palette } from './palette'
import type { SortMode } from './sort'

const AnimatedView = Animated.View
const choices = [['name', 'A to Z'], ['newest', 'Newest first']] as const

export default function SortChips({ order, select, palette }: {
	order: SortMode; select: (order: SortMode) => void; palette: Palette
}) {
	const progress = useRef(new Animated.Value(order === 'newest' ? 1 : 0)).current
	const previous = useRef(order)
	const moving = useRef(false)
	const [activeMotion, setActiveMotion] = useState(false)
	const [reduce, setReduce] = useState(true)
	const { fontScale, width } = useWindowDimensions()
	const nameWidth = Math.ceil(55 * fontScale + 20)
	const newestWidth = Math.ceil(101 * fontScale + 24)
	const gap = 8
	const wrapped = fontScale > 1.45 || nameWidth + newestWidth + gap > width - 24
	useEffect(() => {
		let alive = true
		AccessibilityInfo.isReduceMotionEnabled().then(value => { if (alive) setReduce(value) }).catch(() => {})
		const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
		return () => { alive = false; listener.remove() }
	}, [])
	useEffect(() => {
		const end = order === 'newest' ? 1 : 0
		if (reduce || wrapped) {
			progress.setValue(end)
			moving.current = false
			setActiveMotion(false)
			previous.current = order
			return
		}
		if (previous.current === order) return
		previous.current = order
		moving.current = true
		setActiveMotion(true)
		const animation = Animated.timing(progress, { toValue: end, duration: 380, easing: Easing.inOut(Easing.cubic), useNativeDriver: true })
		animation.start(({ finished }) => {
			if (finished) { moving.current = false; setActiveMotion(false) }
		})
		return () => animation.stop()
	}, [order, progress, reduce, wrapped])
	const leaders = order === 'newest' ? [choices[1], choices[0]] : choices
	const pill = (value: SortMode, label: string) => <Pressable
		accessibilityRole="radio" accessibilityState={{ selected: order === value, disabled: activeMotion }}
		disabled={activeMotion} onPress={() => { if (!moving.current && order !== value) select(value) }}
		style={{ justifyContent: 'center', alignItems: 'center', minHeight: 44, paddingHorizontal: 8,
			borderRadius: 22, borderWidth: 1, borderColor: order === value ? palette.blue : palette.line,
			backgroundColor: order === value ? palette.header : palette.bg }}>
		<Text style={{ color: palette.text, fontWeight: order === value ? '700' : '500' }}>{label}</Text>
	</Pressable>
	if (wrapped || reduce) return <View accessibilityRole="radiogroup" accessibilityLabel="Sort plugins"
		style={{ flexDirection: 'row', flexWrap: 'wrap', gap, marginBottom: 12 }}>
		{leaders.map(([value, label]) => <View key={value}>{pill(value, label)}</View>)}
	</View>
	return <View accessibilityRole="radiogroup" accessibilityLabel="Sort plugins"
		style={{ height: 90, marginBottom: 8 }}>
		{leaders.map(([value, label]) => {
			const name = value === 'name'
			const direction = order === value ? -1 : 1
			const x = progress.interpolate({ inputRange: [0, 1], outputRange: name ? [0, newestWidth + gap] : [nameWidth + gap, 0] })
			const y = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, direction * 22, 0] })
			return <AnimatedView key={value} style={{ position: 'absolute', left: 0, top: 23, width: name ? nameWidth : newestWidth,
				zIndex: order === value ? 1 : 0, transform: [{ translateX: x }, { translateY: y }] }}>
				{pill(value, label)}
			</AnimatedView>
		})}
	</View>
}
