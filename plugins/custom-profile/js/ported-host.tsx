/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor screen takes the whole screen: a black bar with a bare X on the
 * left to leave it, and the editor under it, with the dialogs it opens drawn
 * over the top.
 *
 * The screen is held inside a boundary: if anything in it throws while drawing,
 * the throw stops here and the message is shown on our own screen, so the app
 * and its settings stay usable.
 */
import { Component, type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { DialogHost } from './adapters/dialogs'
import { useEdgeInsets } from './adapters/insets'
import { startPorted } from './bridge'
import { noteError } from './log'
import CustomProfileEditor from './ported/Editor'

function describe(error: unknown): string {
	// Reading anything off the thrown value can itself throw, and this screen must still draw
	try {
		if (error instanceof Error) return `${error.name}: ${error.message}`
		return String(error)
	} catch {
		return 'The editor stopped while it was drawing.'
	}
}

class EditorBoundary extends Component<{ children: ReactNode; onClose: () => void }, { error: string | null }> {
	state: { error: string | null } = { error: null }

	static getDerivedStateFromError(error: unknown) {
		return { error: describe(error) }
	}

	componentDidCatch(error: unknown) {
		noteError('editor screen', error)
	}

	render() {
		if (this.state.error) {
			// Only what cannot throw: a title, the message as plain text, and the button that leaves the screen
			return (
				<View style={s.failed}>
					<Text style={s.failedTitle}>The editor could not open</Text>
					<Text style={s.failedText}>{this.state.error}</Text>
					<Pressable style={s.failedButton} onPress={this.props.onClose} accessibilityRole="button">
						<Text style={s.failedButtonText}>Close</Text>
					</Pressable>
				</View>
			)
		}
		return this.props.children
	}
}

export default function PortedEditorHost({ onClose }: { onClose: () => void }) {
	const insets = useEdgeInsets()
	// What the screen needs from storage is read once, off the first frame, so
	// opening this screen never waits on the disk.
	const [ready, setReady] = useState(false)
	useEffect(() => {
		let alive = true
		const timer = setTimeout(() => {
			try {
				startPorted()
			} catch (error) {
				noteError('editor: storage', error)
			}
			if (alive) setReady(true)
		}, 0)
		return () => {
			alive = false
			clearTimeout(timer)
		}
	}, [])
	return (
		<View style={s.root}>
			<View style={[s.header, { paddingTop: insets.top + 6 }]}>
				<Pressable
					style={s.close}
					onPress={onClose}
					accessibilityRole="button"
					accessibilityLabel="Close"
					hitSlop={12}
				>
					<Text style={s.closeMark}>X</Text>
				</Pressable>
				<Text style={s.title}>Custom Profile</Text>
			</View>
			<View style={s.body}>
				{ready ? (
					<EditorBoundary onClose={onClose}>
						<CustomProfileEditor onClose={onClose} />
					</EditorBoundary>
				) : (
					<ActivityIndicator style={s.waiting} color="#5865f2" />
				)}
			</View>
			<DialogHost />
		</View>
	)
}

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: '#000000' },
	header: {
		backgroundColor: '#000000',
		paddingBottom: 8,
		paddingHorizontal: 8,
		flexDirection: 'row',
		alignItems: 'center',
	},
	close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
	title: {
		position: 'absolute',
		left: 0,
		right: 0,
		textAlign: 'center',
		color: '#f2f3f5',
		fontSize: 18,
		fontWeight: '600',
	},
	closeMark: { color: '#f2f3f5', fontSize: 20, fontWeight: '500' },
	body: { flex: 1, backgroundColor: '#000000' },
	waiting: { marginTop: 40 },
	failed: { flex: 1, padding: 20, gap: 10 },
	failedTitle: { color: '#f2f3f5', fontSize: 17, fontWeight: '600' },
	failedText: { color: '#8a8d93', fontSize: 13, lineHeight: 19 },
	failedButton: {
		marginTop: 8,
		alignSelf: 'flex-start',
		paddingHorizontal: 18,
		height: 42,
		borderRadius: 10,
		backgroundColor: '#5865f2',
		alignItems: 'center',
		justifyContent: 'center',
	},
	failedButtonText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
})
