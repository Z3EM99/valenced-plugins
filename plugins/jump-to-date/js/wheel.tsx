/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * One wheel of a date picker: a column that snaps to a row at a time, with the
 * chosen row sitting in a band and the rows above and below fading into the
 * sheet. Three of these make the compact day-month-year picker; the wheel only
 * reports which row it settled on, and the sheet decides what that means.
 */
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { palette } from './theme'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'

export interface WheelItem {
	value: number
	label: string
}

/** Three rows tall: the chosen one in the middle, one either side to turn to. */
export const WHEEL_ROWS = 3
export const WHEEL_ITEM_HEIGHT = 26

/**
 * The fade at each end, as steps of increasing opacity rather than a gradient:
 * the app has no gradient to draw with here, and four steps over the height of
 * a row read as a fade at this size.
 */
const FADE_STEPS = [0.18, 0.42, 0.7, 0.94]
const FADE_STEP_HEIGHT = Math.round(WHEEL_ITEM_HEIGHT / FADE_STEPS.length)

export function Wheel({
	items,
	index,
	onIndex,
	width,
}: {
	items: WheelItem[]
	index: number
	onIndex: (index: number) => void
	width: number
}) {
	// A wheel can be handed an index it does not have, such as a day left over
	// from a longer month, so it holds one that exists.
	const active = Math.max(0, Math.min(items.length - 1, index))
	const scroller = useRef<ScrollView>(null)
	// The row the wheel is showing, so a scroll the wheel itself caused is not
	// answered by scrolling it back.
	const shown = useRef(active)
	const [ready, setReady] = useState(false)

	const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
		const offset = event.nativeEvent.contentOffset.y
		const next = Math.max(0, Math.min(items.length - 1, Math.round(offset / WHEEL_ITEM_HEIGHT)))
		if (next === shown.current) return
		shown.current = next
		onIndex(next)
	}

	// The first position, once the wheel has been laid out.
	useEffect(() => {
		if (ready) return
		const timer = setTimeout(() => {
			scroller.current?.scrollTo({ y: active * WHEEL_ITEM_HEIGHT, animated: false })
			setReady(true)
		}, 0)
		return () => clearTimeout(timer)
	}, [ready, active])

	// A change from outside the wheel, such as a day picked on the grid, turns it.
	useEffect(() => {
		if (!ready || active === shown.current) return
		shown.current = active
		scroller.current?.scrollTo({ y: active * WHEEL_ITEM_HEIGHT, animated: true })
	}, [active, ready])

	return (
		<View style={[styles.wheel, { width, height: WHEEL_ITEM_HEIGHT * WHEEL_ROWS }]}>
			<View style={styles.band} pointerEvents="none" />
			<ScrollView
				ref={scroller}
				showsVerticalScrollIndicator={false}
				snapToInterval={WHEEL_ITEM_HEIGHT}
				decelerationRate="fast"
				scrollEventThrottle={16}
				contentOffset={{ x: 0, y: active * WHEEL_ITEM_HEIGHT }}
				contentContainerStyle={{ paddingVertical: WHEEL_ITEM_HEIGHT }}
				onMomentumScrollEnd={settle}
				onScrollEndDrag={settle}
			>
				{items.map((item, position) => (
					<View key={item.value} style={styles.slot}>
						<Text
							style={[styles.slotText, position === active && styles.slotTextOn]}
							numberOfLines={1}
						>
							{item.label}
						</Text>
					</View>
				))}
			</ScrollView>
			{FADE_STEPS.map((opacity, step) => (
				<View
					key={`top-${opacity}`}
					style={[
						styles.fade,
						{ top: (FADE_STEPS.length - 1 - step) * FADE_STEP_HEIGHT, height: FADE_STEP_HEIGHT, opacity },
					]}
					pointerEvents="none"
				/>
			))}
			{FADE_STEPS.map((opacity, step) => (
				<View
					key={`bottom-${opacity}`}
					style={[
						styles.fade,
						{ bottom: (FADE_STEPS.length - 1 - step) * FADE_STEP_HEIGHT, height: FADE_STEP_HEIGHT, opacity },
					]}
					pointerEvents="none"
				/>
			))}
		</View>
	)
}

const styles = StyleSheet.create({
	wheel: {
		overflow: 'hidden',
	},
	band: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: WHEEL_ITEM_HEIGHT,
		height: WHEEL_ITEM_HEIGHT,
		borderRadius: 8,
		backgroundColor: palette.band,
		borderWidth: 1,
		borderColor: palette.bandLine,
	},
	slot: {
		height: WHEEL_ITEM_HEIGHT,
		alignItems: 'center',
		justifyContent: 'center',
	},
	slotText: {
		color: palette.muted,
		fontSize: 13,
	},
	slotTextOn: {
		color: palette.strong,
		fontSize: 14,
		fontWeight: '700',
	},
	fade: {
		position: 'absolute',
		left: 0,
		right: 0,
		backgroundColor: palette.sheet,
	},

})
