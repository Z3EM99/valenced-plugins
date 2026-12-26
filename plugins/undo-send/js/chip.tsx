/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The chip itself: one line above the message bar, as wide as its words.
 *
 * It sits in the layout rather than over it. A strip drawn on top would cover
 * either the composer or the last message, and he asked for neither; sitting in
 * the layout pushes the messages up by its own height for a few seconds and
 * then gives the space back. The thin line along its bottom edge is the window
 * running out, so the seconds are visible without a number counting at him.
 */
import { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { selectedChannelId } from './channel'
import { pending, settle, subscribe } from './pending'
import type { Pending } from './pending'
import { removeMessage } from './remove'
import { metrics, palette } from './theme'

/** How long "Removed" stays before the chip goes. */
const LINGER_MS = 1400

export function UndoChip() {
	const [state, setState] = useState<Pending | null>(pending)
	const rail = useRef(new Animated.Value(1)).current

	useEffect(() => subscribe(() => setState(pending())), [])

	const armed = state?.state === 'armed'
	const messageId = state?.messageId

	useEffect(() => {
		if (!armed) return
		rail.setValue(1)
		const run = Animated.timing(rail, {
			toValue: 0,
			duration: state?.windowMs ?? 5000,
			useNativeDriver: true,
		})
		run.start()
		return () => run.stop()
	}, [armed, messageId, rail, state?.windowMs])

	if (!state) return null
	// The window can outlive the chat he is looking at; the chip does not.
	if (state.channelId !== selectedChannelId()) return null

	const undo = () => {
		const target = pending()
		if (!target || target.state !== 'armed') return
		void removeMessage(target.channelId, target.messageId).then(ok => {
			settle(ok ? 'removed' : 'failed', LINGER_MS)
		})
	}

	const label =
		state.state === 'removed'
			? 'Removed'
			: state.state === 'failed'
				? 'Could not remove'
				: 'Sent'

	return (
		<View style={styles.host} pointerEvents="box-none">
			<View style={styles.chip}>
				<Text style={styles.label}>{label}</Text>
				{armed ? (
					<Pressable
						onPress={undo}
						hitSlop={10}
						accessibilityRole="button"
						accessibilityLabel="Undo send"
						style={({ pressed }: { pressed: boolean }) => [
							styles.action,
							pressed ? styles.pressed : null,
						]}
					>
						<Text style={styles.actionText}>Undo</Text>
					</Pressable>
				) : null}
				{armed ? (
					<Animated.View
						pointerEvents="none"
						style={[
							styles.rail,
							// The line has to drain from its left end, not its middle.
							{ transform: [{ scaleX: rail }], transformOrigin: 'left' } as never,
						]}
					/>
				) : null}
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	host: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		paddingHorizontal: metrics.inset,
		paddingVertical: metrics.room,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		height: metrics.height,
		paddingLeft: 12,
		paddingRight: 2,
		borderRadius: metrics.radius,
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		overflow: 'hidden',
	},
	label: {
		color: palette.muted,
		fontSize: 12,
		letterSpacing: 0.2,
	},
	action: {
		marginLeft: 6,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 12,
	},
	pressed: {
		opacity: 0.55,
	},
	actionText: {
		color: palette.accent,
		fontSize: 12,
		fontWeight: '600',
		letterSpacing: 0.2,
	},
	rail: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		height: metrics.rail,
		backgroundColor: palette.accent,
	},
})
