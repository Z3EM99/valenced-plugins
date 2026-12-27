/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The AI row above the DM list, and the answer screen it opens. It is drawn by
 * the same component the community plugins add their tabs to (the Messages
 * header), appended under it, and it is wrapped so that a failure here can only
 * lose the row, never the list.
 */
import { after } from '@valenced/patcher'
import { Component, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { findModule } from './find'
import { closeFrom, isOpenFor, openFrom, subscribe } from './open'
import AiSheet from './sheet'
import { useSettings } from './store'
import { log, noteError } from './log'
import { palette } from './theme'
import type { ReactNode } from 'react'

const HEADER = 'modules/main_tabs_v2/native/tabs/messages/MessagesHeader.tsx'

/** Keeps a failure inside the row. */
class Guard extends Component<{ children?: ReactNode }, { failed: boolean }> {
	state = { failed: false }

	static getDerivedStateFromError(): { failed: boolean } {
		return { failed: true }
	}

	componentDidCatch(error: unknown): void {
		noteError('dm row', error)
	}

	render(): ReactNode {
		if (this.state.failed) return null
		return this.props.children ?? null
	}
}

export function AiDmRow() {
	const [open, setOpen] = useState(isOpenFor('dm'))
	const current = useSettings()

	useEffect(
		() =>
			subscribe(() => {
				setOpen(isOpenFor('dm'))
			}),
		[],
	)

	if (!current.dmRow) return null

	return (
		<>
			<Pressable
				style={styles.row}
				onPress={() => {
					log('the DM list row was tapped')
					openFrom('dm')
				}}
				accessibilityRole="button"
				accessibilityLabel="AI"
			>
				<View style={styles.avatar}>
					<Text style={styles.avatarGlyph}>✦</Text>
				</View>
				<View style={styles.text}>
					<Text style={styles.name} numberOfLines={1}>
						AI
					</Text>
					<Text style={styles.detail} numberOfLines={1}>
						Ask about any message
					</Text>
				</View>
			</Pressable>
			<AiSheet
				visible={open}
				fromComposer={false}
				onClose={() => closeFrom('dm')}
				channelId={null}
			/>
		</>
	)
}

/** Adds the row under the Messages header, when the setting is on. */
export function installDmRow(cleanup: (fn: () => unknown) => unknown): void {
	cleanup(
		findModule(HEADER, ['MessagesHeader'], (mod: unknown) => {
			const target = (mod as Record<string, any>)?.default
			const host =
				typeof target?.type === 'function'
					? { object: target as Record<string, any>, key: 'type' }
					: typeof target === 'function'
						? { object: mod as Record<string, any>, key: 'default' }
						: null
			if (!host) {
				log('dm row: the Messages header was not a component')
				return
			}
			try {
				cleanup(
					after(
						host.object,
						host.key,
						((output: ReactNode) => (
							<>
								{output}
								<Guard>
									<AiDmRow />
								</Guard>
							</>
						)) as never,
					),
				)
				log('dm row: the row is above the DM list')
			} catch (error) {
				noteError('dm row patch', error)
			}
		}),
	)
}

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 14,
		paddingVertical: 9,
		width: '100%',
	},
	avatar: {
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarGlyph: { color: '#ffffff', fontSize: 18, lineHeight: 22 },
	text: { flex: 1 },
	name: { color: palette.strong, fontSize: 15, fontWeight: '700' },
	detail: { color: palette.muted, fontSize: 12, marginTop: 1 },
})
