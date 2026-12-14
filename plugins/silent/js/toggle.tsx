/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Pressable, StyleSheet, View } from 'react-native'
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
})
