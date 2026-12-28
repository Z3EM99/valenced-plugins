/*
 * Part of Plugin Doctor, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's only screen: what the doctor caught, and one row that copies all
 * of it. Nothing here does any work until it is drawn.
 */
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { logText } from './log'
import { useDoctor } from './watch'

let sheet: ReturnType<typeof build> | null = null

function build() {
	return StyleSheet.create({
		root: { flex: 1, backgroundColor: '#000000' },
		content: { padding: 16 },
		card: {
			backgroundColor: '#1a1b1e',
			borderRadius: 12,
			borderWidth: StyleSheet.hairlineWidth,
			borderColor: '#232428',
			overflow: 'hidden',
		},
		row: {
			flexDirection: 'row',
			alignItems: 'center',
			paddingHorizontal: 14,
			paddingVertical: 14,
			minHeight: 56,
		},
		rowText: { flex: 1, paddingRight: 12 },
		rowTitle: { color: '#f2f3f5', fontSize: 15, fontWeight: '600' },
		rowHint: { color: '#8a8d93', fontSize: 12, marginTop: 3 },
		body: {
			marginTop: 14,
			backgroundColor: '#111214',
			borderRadius: 10,
			borderWidth: StyleSheet.hairlineWidth,
			borderColor: '#2c2e33',
			padding: 12,
		},
		mono: { color: '#dbdee1', fontSize: 11, lineHeight: 16 },
		foot: { color: '#8a8d93', fontSize: 11, marginTop: 14, lineHeight: 16 },
	})
}

function styles() {
	if (!sheet) sheet = build()
	return sheet
}

export default function DoctorScreen() {
	const state = useDoctor()
	const [copied, setCopied] = useState(false)
	const s = styles()
	const text = logText(state)

	return (
		<View style={s.root}>
			<ScrollView contentContainerStyle={s.content}>
				<View style={s.card}>
					<Pressable
						style={s.row}
						onPress={() => {
							try {
								Clipboard.setString(text)
								setCopied(true)
								setTimeout(() => setCopied(false), 2000)
							} catch {
								// Nothing to do if the clipboard refuses.
							}
						}}
					>
						<View style={s.rowText}>
							<Text style={s.rowTitle}>Copy log</Text>
							<Text style={s.rowHint}>
								{copied ? 'Copied to the clipboard' : `${state.entries.length} recorded`}
							</Text>
						</View>
					</Pressable>
				</View>

				<View style={s.body}>
					<Text style={s.mono}>{text}</Text>
				</View>

				<Text style={s.foot}>
					Plugin Doctor 1.0.1. It only watches: it never changes another plugin or the app.
				</Text>
			</ScrollView>
		</View>
	)
}
