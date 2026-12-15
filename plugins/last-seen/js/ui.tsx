/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Design } from '@valenced/discord/design'
import { View } from 'react-native'
import type { StyleProp, TextStyle, ViewStyle } from 'react-native'

const { Text } = Design

/** The green dot beside an available contact. */
export function Dot({ style }: { style?: StyleProp<ViewStyle> }) {
	return (
		<View
			style={[
				{
					width: 7,
					height: 7,
					borderRadius: 4,
					backgroundColor: '#23a55a',
					marginEnd: 5,
				},
				style as ViewStyle,
			]}
		/>
	)
}

/** One muted line, the same shape everywhere it appears. */
export function Line({
	text,
	align,
	style,
}: {
	text: string
	align?: 'left' | 'right' | 'center'
	style?: StyleProp<TextStyle>
}) {
	return (
		<Text
			variant="text-xs/medium"
			color="text-muted"
			style={[{ textAlign: align ?? 'left' }, style] as never}
			numberOfLines={1}
		>
			{text}
		</Text>
	)
}

/** A line with the dot in front of it, for someone who is available now. */
export function DotLine({ text }: { text: string }) {
	return (
		<View
			style={{
				flexDirection: 'row',
				alignItems: 'center',
			}}
		>
			<Dot />
			<Line text={text} />
		</View>
	)
}
