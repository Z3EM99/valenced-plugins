/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The chips: one card per held message, above the message bar.
 *
 * Each card carries the message he just wrote, the seconds he has left to take
 * it back, and its own Undo. When more than one message is waiting they stack,
 * oldest at the top and each new one under it, so the column reads the way the
 * chat will: the message that goes first is the one on top. Every card counts
 * its own window and its Undo reaches only its own message.
 *
 * They sit in the layout rather than over it: a strip drawn on top would cover
 * either the composer or the last message, and he asked for neither. The stack
 * stands clear of the composer by its own bottom margin, and the thin line along
 * a card's bottom edge is that card's window running out.
 *
 * Everything here is built from names imported one at a time. A property read
 * like `Animated.View` is not safe in this build: both halves are import names,
 * and the build rewrites each half into its full module path, which produced
 * `...Animated.valenced.react.ReactNative.View` in 1.0.0 and took the chat down
 * on the first render. The rail drains by width instead, and nothing in this
 * file reads a property off one imported name with another.
 */
import { useEffect, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from 'react-native'
import { selectedChannelId } from './channel'
import { noteError } from './log'
import { pending, subscribe, takeBack } from './pending'
import type { Hold } from './pending'
import { metrics, palette } from './theme'

/** How often a chip is redrawn while its window runs. */
const TICK_MS = 100

export function UndoChip() {
	const [held, setHeld] = useState<Hold[]>(pending)

	useEffect(() => subscribe(() => setHeld(pending())), [])

	// The window can outlive the chat he is looking at; a chip does not. Every
	// message waiting in this chat gets its card, oldest at the top.
	const channel = selectedChannelId()
	const shown = held.filter(one => one.channelId === channel)

	// How wide a card may be, in points from the screen rather than a percentage.
	// A card that measured itself against the scrolling container came out wider
	// than the screen on his phone and lost its own Undo off the right edge, so
	// the width is worked out here, once, and the card is never asked to guess.
	const { width } = useWindowDimensions()
	const room = Math.max(200, Math.round(width - metrics.inset * 2))
	const cardWidth = Math.round(room * 0.86)

	if (shown.length === 0) return null

	// A render that throws here would take the chat down with it, so the tree is
	// built inside a guard: a failure leaves no chip and a line in the log.
	try {
		// No limit on how many wait at once. Past the height the stack is allowed,
		// it scrolls instead of growing until it covers the chat: every card stays
		// reachable, and the ones at the top are the ones about to go.
		return (
			<View style={[styles.host, { width }]} pointerEvents="box-none">
				<ScrollView
					style={[styles.stack, { width: room }]}
					contentContainerStyle={styles.stackContent}
					showsVerticalScrollIndicator={false}
					bounces={false}
				>
					{shown.map((one, index) => (
						<HeldChip
							key={one.id}
							hold={one}
							spaced={index > 0}
							maxWidth={cardWidth}
						/>
					))}
				</ScrollView>
			</View>
		)
	} catch (error) {
		noteError('chip render', error)
		return null
	}
}

/** One held message: its preview, its countdown, its Undo. */
function HeldChip({
	hold,
	spaced,
	maxWidth,
}: {
	hold: Hold
	spaced: boolean
	maxWidth: number
}) {
	const [left, setLeft] = useState(1)

	// The count runs from the moment this message was caught, so a card that
	// arrives later never shortens or restarts an earlier one.
	useEffect(() => {
		const ends = hold.startedAt + hold.windowMs
		const read = () => {
			const remaining = ends - Date.now()
			setLeft(remaining <= 0 ? 0 : remaining / hold.windowMs)
		}
		read()
		const tick = setInterval(() => {
			read()
			if (Date.now() >= ends) clearInterval(tick)
		}, TICK_MS)
		return () => clearInterval(tick)
	}, [hold.id, hold.startedAt, hold.windowMs])

	const seconds = Math.max(1, Math.ceil((left * hold.windowMs) / 1000))

	const undo = () => {
		try {
			takeBack(hold.id)
		} catch (error) {
			noteError('undo', error)
		}
	}

	return (
		<View
			style={[
				styles.chip,
				spaced ? styles.spaced : null,
				{ maxWidth },
			]}
		>
			{hold.preview ? (
				<Text style={styles.preview} numberOfLines={2} ellipsizeMode="tail">
					{hold.preview}
				</Text>
			) : null}
			<View style={styles.row}>
				<Text style={styles.label}>{`Sending in ${seconds}s`}</Text>
				<Pressable
					onPress={undo}
					hitSlop={12}
					accessibilityRole="button"
					accessibilityLabel="Undo send"
					style={({ pressed }: { pressed: boolean }) => [
						styles.action,
						pressed ? styles.pressed : null,
					]}
				>
					<Text style={styles.actionText}>Undo</Text>
				</Pressable>
			</View>
			<View
				pointerEvents="none"
				style={[styles.rail, { width: `${Math.round(left * 100)}%` }]}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	host: {
		flexDirection: 'column',
		alignItems: 'flex-end',
		paddingHorizontal: metrics.inset,
		// Clear of the composer rather than tight against it: the stack stands on
		// its own above the bar, and the gap is what makes that read.
		paddingTop: metrics.room,
		paddingBottom: metrics.lift,
	},
	// The stack takes the height it needs until it reaches the cap, then scrolls.
	stack: {
		flexGrow: 0,
		maxHeight: metrics.stackMax,
	},
	stackContent: {
		alignItems: 'flex-end',
	},
	chip: {
		// A card keeps its own height when the stack is tall enough to scroll.
		// (React Native's own default; said out loud so the web preview agrees.)
		flexShrink: 0,
		paddingLeft: 12,
		paddingRight: 4,
		paddingTop: 9,
		paddingBottom: 5,
		borderRadius: 16,
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		overflow: 'hidden',
	},
	// The gap between two waiting cards, so each one reads as its own message.
	spaced: {
		marginTop: metrics.stack,
	},
	preview: {
		color: palette.text,
		fontSize: 13,
		lineHeight: 18,
		paddingRight: 8,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 2,
		flexShrink: 0,
	},
	label: {
		color: palette.muted,
		fontSize: 12,
		letterSpacing: 0.2,
	},
	action: {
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
