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
 *
 * Everything here is built from names imported one at a time. A property read
 * like `Animated.View` is not safe in this build: both halves are import names,
 * and the build rewrites each half into its full module path, which produced
 * `...Animated.valenced.react.ReactNative.View` in 1.0.0 and took the chat down
 * on the first render. The rail drains by width instead, and nothing in this
 * file reads a property off one imported name with another.
 */
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { selectedChannelId } from './channel'
import { noteError } from './log'
import { pending, settle, subscribe } from './pending'
import type { Pending } from './pending'
import { removeMessage } from './remove'
import { metrics, palette } from './theme'

/** How long "Removed" stays before the chip goes. */
const LINGER_MS = 1400

/** How often the rail is redrawn while the window runs. */
const TICK_MS = 100

export function UndoChip() {
	const [state, setState] = useState<Pending | null>(pending)
	const [left, setLeft] = useState(1)

	useEffect(() => subscribe(() => setState(pending())), [])

	const armed = state?.state === 'armed'
	const messageId = state?.messageId
	const windowMs = state?.windowMs ?? 5000

	// The window running out, drawn as the rail's width. Nothing here animates
	// natively: a percentage width is enough for a two pixel line, and it cannot
	// throw the way a missing animated component can.
	useEffect(() => {
		if (!armed) return
		const started = Date.now()
		setLeft(1)
		const tick = setInterval(() => {
			const gone = (Date.now() - started) / windowMs
			setLeft(gone >= 1 ? 0 : 1 - gone)
			if (gone >= 1) clearInterval(tick)
		}, TICK_MS)
		return () => clearInterval(tick)
	}, [armed, messageId, windowMs])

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

	// A render that throws here would take the chat down with it, so the tree is
	// built inside a guard: a failure leaves no chip and a line in the log.
	try {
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
						<View
							pointerEvents="none"
							style={[styles.rail, { width: `${Math.round(left * 100)}%` }]}
						/>
					) : null}
				</View>
			</View>
		)
	} catch (error) {
		noteError('chip render', error)
		return null
	}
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
		bottom: 0,
		height: metrics.rail,
		backgroundColor: palette.accent,
	},
})
