/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the root of the
 * repository.
 *
 * The quick on/off control, for the chat he is in.
 *
 * A held message is right in one conversation and wrong in another, so the
 * switch lives in the chat itself: one tap stops the holding here, another
 * starts it again, and no other chat changes.
 *
 * It is drawn the way Discord draws the buttons in the message bar itself: one
 * glyph at the bar's own icon size, in the bar's own icon grey, with no box, no
 * track and no label. On, it is the light grey of the emoji and the plus beside
 * it; off, it is dimmed and a thin line crosses the glyph out.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { selectedChannelId } from './channel'
import { noteError } from './log'
import { toggleChannel, useSettings } from './store'
import { palette } from './theme'

export function UndoToggle({ variant = 'bar' }: { variant?: 'bar' | 'header' }) {
	const current = useSettings()
	const channel = selectedChannelId()

	// Without a chat there is nothing to switch, and the button would lie.
	if (!channel) return null

	const on = !current.quiet.includes(channel)
	// The bar's own icon grey, dimmed when the control is off.
	// In the header the control is a twin of Jump to Date's calendar button: the
	// same raised card, the same 26 point circle, the same ink. In the bar it is
	// one of the bar's own icons. Both come from the same source, so the pair in
	// the header matches by construction.
	const inHeader = variant === 'header'
	const colour = inHeader
		? on
			? palette.text
			: palette.muted
		: on
			? palette.icon
			: palette.off

	const press = () => {
		try {
			toggleChannel(channel)
		} catch (error) {
			noteError('toggle', error)
		}
	}

	// A throw here would take the chat down with it, so the tree is built inside
	// a guard: a failure leaves no button and a line in the log.
	try {
		return (
			<Pressable
				onPress={press}
				hitSlop={inHeader ? 12 : 8}
				accessibilityRole="switch"
				accessibilityState={{ checked: on }}
				accessibilityLabel={
					on ? 'Undo Send is on in this chat' : 'Undo Send is off in this chat'
				}
				style={({ pressed }: { pressed: boolean }) => [
					inHeader ? styles.headerButton : styles.button,
					pressed ? styles.pressed : null,
				]}
			>
				<View style={inHeader ? styles.headerMark : styles.mark}>
					<Text
						style={[
							inHeader ? styles.headerGlyph : styles.glyph,
							{ color: colour },
						]}
					>
						↺
					</Text>
					{on ? null : <View pointerEvents="none" style={styles.slash} />}
				</View>
			</Pressable>
		)
	} catch (error) {
		noteError('toggle render', error)
		return null
	}
}

const styles = StyleSheet.create({
	// Jump to Date's calendar button, copied: the raised card and the 26 circle.
	headerButton: {
		marginLeft: 8,
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
	},
	headerMark: {
		width: 17,
		height: 17,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerGlyph: {
		fontSize: 13,
		lineHeight: 15,
	},
	button: {
		alignItems: 'center',
		justifyContent: 'center',
		width: 32,
		height: 32,
		borderRadius: 16,
	},
	pressed: {
		opacity: 0.6,
	},
	mark: {
		width: 24,
		height: 24,
		alignItems: 'center',
		justifyContent: 'center',
	},
	glyph: {
		fontSize: 19,
		lineHeight: 21,
	},
	slash: {
		position: 'absolute',
		width: 18,
		height: 1.5,
		borderRadius: 1,
		backgroundColor: palette.off,
		transform: [{ rotate: '-45deg' }],
	},
})
