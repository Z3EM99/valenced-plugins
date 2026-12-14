/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { palette } from './theme'

/** The white pill of the approved page: a black knob when it is on, a grey one when it is off. */
export function Toggle({
	value,
	onChange,
	label,
}: {
	value: boolean
	onChange: (value: boolean) => void
	label: string
}) {
	return (
		<Pressable
			onPress={() => onChange(!value)}
			hitSlop={10}
			accessibilityRole="switch"
			accessibilityLabel={label}
			accessibilityState={{ checked: value }}
			style={({ pressed }) => [
				styles.track,
				value ? styles.on : styles.off,
				pressed && styles.pressed,
			]}
		>
			<View style={[styles.knob, value ? styles.knobOn : styles.knobOff]} />
		</Pressable>
	)
}

/** Left or right of the chat bar, as two chips. */
export function SideChoice({
	value,
	onChange,
}: {
	value: 'left' | 'right'
	onChange: (side: 'left' | 'right') => void
}) {
	return (
		<View style={styles.chips}>
			{(['left', 'right'] as const).map(side => (
				<Pressable
					key={side}
					onPress={() => onChange(side)}
					accessibilityRole="button"
					accessibilityLabel={side === 'left' ? 'Left' : 'Right'}
					accessibilityState={{ selected: value === side }}
					style={[styles.chip, value === side && styles.chipOn]}
				>
					<Text style={[styles.chipText, value === side && styles.chipTextOn]}>
						{side === 'left' ? 'Left' : 'Right'}
					</Text>
				</Pressable>
			))}
		</View>
	)
}

const styles = StyleSheet.create({
	track: {
		width: 40,
		height: 24,
		borderRadius: 12,
		padding: 3,
		justifyContent: 'center',
	},
	on: { backgroundColor: palette.trackOn, alignItems: 'flex-end' },
	off: { backgroundColor: palette.trackOff, alignItems: 'flex-start' },
	knob: { width: 18, height: 18, borderRadius: 9 },
	knobOn: { backgroundColor: palette.knobOn },
	knobOff: { backgroundColor: palette.knobOff },
	pressed: { opacity: 0.75 },
	chips: { flexDirection: 'row', gap: 8 },
	chip: {
		borderRadius: 8,
		paddingHorizontal: 14,
		paddingVertical: 6,
		backgroundColor: palette.trackOff,
	},
	chipOn: { backgroundColor: palette.text },
	chipText: { color: palette.body, fontSize: 13, fontWeight: '600' },
	chipTextOn: { color: palette.knobOn },
})
