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
import { probeAccountActions, probeBadges } from './badgeprobe'
import { copyLog } from './log'
import { redraw } from './render'
import { ensureBound, hasAnything, setLookInAccount, setLookInEdit, useSettings, type Profile } from './store'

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
	// The directory is only read here if it answered nothing at start
	probeBadges(true)
	// Read-only: what this build calls its account update, for the two switches' guard
	probeAccountActions()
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
						title="Custom look in Edit"
						hint={
							settings.lookInEdit
								? 'On: your profile screen shows your custom look.'
								: 'Off: your profile screen shows the real one.'
						}
						right={
							<Switch
								value={settings.lookInEdit}
								onValueChange={next => {
									setLookInEdit(next)
									// Screens already open read the new setting on their next draw
									redraw()
								}}
							/>
						}
					/>
					<View style={s.divider} />
					<Row
						title="Custom name in Account"
						hint={
							settings.lookInAccount
								? 'On: Settings, Account shows your custom username.'
								: 'Off: Settings, Account shows the real one.'
						}
						right={
							<Switch
								value={settings.lookInAccount}
								onValueChange={next => {
									setLookInAccount(next)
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

				<Text style={s.foot}>Custom Profile 1.0.33</Text>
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
})
