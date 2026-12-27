/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The sparkle that sits beside the message box, and the answer screen it opens.
 * One element, made once, so a redraw of the message bar does not remount the
 * sheet while he is reading it.
 */
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { quotedMessage, typedText } from './capture'
import { selectedChannelId } from './channel'
import AiChat from './chat'
import { closeFrom, isOpenFor, openFrom, seedFor, subscribe } from './open'
import { palette } from './theme'
import type { ReactElement } from 'react'

let hostElement: ReactElement | null = null

export function aiHost(): ReactElement {
	if (!hostElement) hostElement = <AiHost key="com.z3em99.ai.host" />
	return hostElement
}

export function AiHost() {
	const [open, setOpen] = useState(isOpenFor('composer'))

	useEffect(
		() =>
			subscribe(() => {
				setOpen(isOpenFor('composer'))
			}),
		[],
	)

	return (
		<View style={styles.wrap}>
			<Pressable
				style={styles.button}
				onPress={() => {
					const reply = quotedMessage()
					openFrom('composer', {
						quote: reply ? { author: reply.author, content: reply.content } : undefined,
						typed: typedText(),
						messageId: reply?.id ?? null,
						channelId: selectedChannelId(),
					})
				}}
				accessibilityRole="button"
				accessibilityLabel="Ask AI"
			>
				<Text style={styles.glyph}>✦</Text>
			</Pressable>
			<AiChat
				visible={open}
				onClose={() => closeFrom('composer')}
				seed={seedFor('composer')}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	wrap: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingLeft: 2,
	},
	button: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: palette.accentSoft,
		alignItems: 'center',
		justifyContent: 'center',
	},
	glyph: {
		color: palette.strong,
		fontSize: 15,
		lineHeight: 20,
	},
})
