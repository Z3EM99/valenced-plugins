/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's own screen: the row that opens the editor, and Copy log. The
 * editor takes over the whole screen while it is open, so nothing else has to
 * know how to host it.
 */
import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import PortedEditorHost from './ported-host'
import { copyLog, pluginVersion, sayVersionWhenKnown } from './log'
import { redraw } from './render'
import { ensureBound, hasAnything, setChosenFirst, setShowAllBadges, useSettings, type Profile } from './store'

const BG = '#000000'
const CARD = '#1a1b1e'
const LINE = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const BLUE = '#5865f2'

function Row(props: {
	title: string
	hint?: string
	onPress?: () => void
	right?: ReactNode
}) {
	return (
		<Pressable
			style={s.row}
			onPress={props.onPress}
			disabled={!props.onPress}
		>
			<View style={s.rowText}>
				<Text style={s.rowTitle}>{props.title}</Text>
				{props.hint ? <Text style={s.rowHint}>{props.hint}</Text> : null}
			</View>
			{props.right ?? null}
		</Pressable>
	)
}

export default function SettingsScreen() {
	// The storage document is bound here, the first time this screen is drawn,
	// rather than while the app was starting.
	ensureBound()
	// Opening this screen is another chance to read the version, for a start that ran before the manifest was there
	sayVersionWhenKnown()
	const settings = useSettings()
	const [editing, setEditing] = useState(false)
	const [copied, setCopied] = useState(false)

	if (editing) {
		return <PortedEditorHost onClose={() => setEditing(false)} />
	}

	const filled = hasAnything(settings.profile)
	const summary = filled
		? Object.keys(settings.profile).filter(
				key => settings.profile[key as keyof Profile] !== undefined,
			).length + ' parts set'
		: 'Nothing set yet'

	return (
		<View style={s.root}>
			<ScrollView contentContainerStyle={s.content}>
				<View style={s.card}>
					<Row
						title="Open Custom Profile"
						hint={summary}
						onPress={() => setEditing(true)}
					/>
					<View style={s.divider} />
					<Row
						title="Show all badges"
						hint={
							settings.showAllBadges
								? 'On: every badge you set is drawn on your profile.'
								: 'Off: the profile draws the first six and a count.'
						}
						right={
							<Switch
								value={settings.showAllBadges}
								onValueChange={next => {
									setShowAllBadges(next)
									// The row reads the switch on its next draw
									redraw()
								}}
							/>
						}
					/>
					<View style={s.divider} />
					<Row
						title="Your item first in the shop"
						hint={
							settings.chosenFirst
								? 'On: the item you are wearing is the first tile in its shop section.'
								: 'Off: the shop keeps Discord\'s own order.'
						}
						right={
							<Switch
								value={settings.chosenFirst}
								onValueChange={next => {
									setChosenFirst(next)
									// The editor reads the switch on its next draw
									redraw()
								}}
							/>
						}
					/>
					<View style={s.divider} />
					<Row
						title="Copy log"
						hint={copied ? 'Copied to the clipboard' : 'What the plugin found and did.'}
						onPress={() => {
							copyLog()
							setCopied(true)
							setTimeout(() => setCopied(false), 2000)
						}}
					/>
				</View>

				<Text style={s.foot}>Custom Profile {pluginVersion()}</Text>
				<Text style={s.foot}>
					Name, avatar, banner, bio, colours, pronouns, badges and shop items, from Discord's own shop. Nothing leaves this phone.
				</Text>
			</ScrollView>
		</View>
	)
}

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: BG },
	content: { padding: 16 },
	card: {
		backgroundColor: CARD,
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
		minHeight: 64,
	},
	rowText: { flex: 1, paddingRight: 12 },
	rowTitle: { color: TEXT, fontSize: 15, fontWeight: '600' },
	rowHint: { color: MUTED, fontSize: 12, marginTop: 3 },

	divider: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: LINE,
		marginLeft: 14,
	},
	foot: { color: MUTED, fontSize: 11, marginTop: 14, lineHeight: 16 },
	styleBlock: { paddingBottom: 14 },
	styleHead: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 },
	preview: { paddingHorizontal: 14, paddingBottom: 10, fontSize: 20 },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingBottom: 10 },
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 14,
		borderWidth: 1,
		borderColor: LINE,
		backgroundColor: CARD,
	},
	chipOn: { backgroundColor: BLUE, borderColor: BLUE },
	chipText: { color: TEXT, fontSize: 12 },
	chipTextOn: { color: '#ffffff', fontWeight: '600' },
	swatch: { width: 10, height: 10, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: LINE },
})
