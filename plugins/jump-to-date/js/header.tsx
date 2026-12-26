/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a small calendar button beside the name of the chat that is open.
 *
 * The header's title is drawn by Discord's own shared header module, the one
 * Custom Text Color already paints a name colour through, so the button goes
 * where the title is drawn rather than floating over the message list: it sits
 * in the header's own row, follows its layout, and disappears with the screen.
 * The sheet is mounted here too, so opening the calendar needs nothing else.
 */
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { createElement, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { CalendarSheet } from './calendar'
import { log, noteError } from './log'
import { useSettings } from './store'
import { palette } from './theme'
import type { ReactNode } from 'react'

type Any = Record<string, any>

/** The app's SVG parts, found once; null means the glyph is drawn as a character. */
let svg: Any | null = null
let looked = false

function svgParts(): Any | null {
	if (looked) return svg
	looked = true
	try {
		const found = lookupModule(withProps('Svg', 'Path'))[0] as Any | undefined
		if (
			found &&
			typeof found.Svg === 'function' &&
			typeof found.Path === 'function'
		) {
			svg = found
		}
	} catch {
		svg = null
	}
	return svg
}

function CalendarGlyph({ size = 17 }: { size?: number }) {
	const parts = svgParts()
	if (!parts) {
		return <Text style={[styles.glyphText, { fontSize: size }]}>▦</Text>
	}
	const Svg = parts.Svg
	const Path = parts.Path
	const Rect = parts.Rect
	const ink = palette.text
	return (
		<Svg width={size} height={size} viewBox="0 0 24 24">
			{Rect ? (
				<Rect
					x={3}
					y={5}
					width={18}
					height={16}
					rx={3}
					stroke={ink}
					strokeWidth={2}
					fill="none"
				/>
			) : null}
			<Path d="M3 10h18" stroke={ink} strokeWidth={2} />
			<Path d="M8 3.5v3.5M16 3.5v3.5" stroke={ink} strokeWidth={2} strokeLinecap="round" />
		</Svg>
	)
}

/** The header's title, with the button after it, and the sheet they open. */
export function HeaderControl({ title }: { title: ReactNode }) {
	const current = useSettings()
	const [open, setOpen] = useState(false)

	return (
		<View style={styles.row}>
			{title}
			{current.headerButton ? (
				<Pressable
					onPress={() => setOpen(true)}
					hitSlop={12}
					accessibilityRole="button"
					accessibilityLabel="Jump to date"
					style={({ pressed }) => [styles.button, pressed && styles.pressed]}
				>
					<CalendarGlyph />
				</Pressable>
			) : null}
			<CalendarSheet open={open} onClose={() => setOpen(false)} />
		</View>
	)
}

/** Adds the button to the chat header. */
export function patchHeader(cleanup: (fn: () => unknown) => unknown): void {
	try {
		cleanup(
			getModules(
				withProps('renderChannelTitle', 'renderGroupDMIcon'),
				module => {
					const exports = module as Any
					const host =
						typeof exports?.renderChannelTitle === 'function'
							? exports
							: exports?.default
					if (typeof host?.renderChannelTitle !== 'function') {
						log('the chat header module has no renderChannelTitle')
						return
					}
					try {
						cleanup(
							instead(host, 'renderChannelTitle', function (
								this: unknown,
								args: unknown[],
								original: (...params: unknown[]) => unknown,
							) {
								const tree = Reflect.apply(original, this, args)
								try {
									// Only a chat has a name and options; the other headers keep their
									// own layout untouched.
									if (typeof args?.[0] !== 'string') return tree
									const options = args?.[1]
									if (!options || typeof options !== 'object') return tree
									return createElement(HeaderControl, {
										key: 'jump-to-date-header',
										title: tree as ReactNode,
									})
								} catch (error) {
									noteError('header', error)
									return tree
								}
							}),
						)
						log('the calendar button is in the chat header')
					} catch (error) {
						noteError('header', error)
					}
				},
				{ max: 1 },
			),
		)
	} catch (error) {
		noteError('header lookup', error)
	}
}

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		flexShrink: 1,
	},
	button: {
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
	pressed: {
		opacity: 0.6,
	},
	glyphText: {
		color: palette.text,
	},
})
