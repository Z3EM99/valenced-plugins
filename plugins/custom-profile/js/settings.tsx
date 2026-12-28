/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's own screen: the row that opens the editor, a switch to turn the
 * profile off without losing it, and Copy log. The editor takes over the whole
 * screen while it is open, so nothing else has to know how to host it.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	View,
} from 'react-native'
import Editor from './editor'
import { copyLog, log } from './log'
import { runProbe } from './probe'
import { redraw, seedBadgeLibrary } from './render'
import {
	addPreset,
	hasAnything,
	removePreset,
	saveProfile,
	setEnabled,
	useSettings,
	type Profile,
} from './store'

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
	const settings = useSettings()
	const [editing, setEditing] = useState(false)
	const [copied, setCopied] = useState(false)
	const [, bump] = useState(0)

	// Fills the badge pictures from profiles Discord already holds, so the
	// chips have real art the first time the editor opens.
	useEffect(() => {
		seedBadgeLibrary()
		bump(1)
	}, [])

	const onSave = (profile: Profile) => {
		saveProfile(profile)
		log(`saved: ${Object.keys(profile).join(', ') || 'nothing'}`)
		setEditing(false)
		redraw()
	}

	if (editing) {
		return (
			<Editor
				profile={settings.profile}
				presets={settings.presets}
				badgeArt={settings.badgeArt}
				onSave={onSave}
				onRepair={() => {
					saveProfile(settings.profile)
					redraw()
					log('repair: profile applied again')
				}}
				onSavePreset={(name, profile) => {
					addPreset(name, profile)
					log(`preset saved: ${name}`)
				}}
				onDeletePreset={index => {
					removePreset(index)
					log(`preset ${index} deleted`)
				}}
				onClose={() => setEditing(false)}
			/>
		)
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
						title="Show my custom profile"
						hint="Only you see it. Off keeps what you saved."
						right={
							<Switch
								value={settings.enabled}
								onValueChange={value => {
									setEnabled(value)
									redraw()
								}}
								trackColor={{ false: '#3a3c42', true: BLUE }}
							/>
						}
					/>
					<View style={s.divider} />
					<Row
						title="Run probe"
						hint="Reads what this Discord build has for badges and the shop, and copies it."
						onPress={() => {
							const lines = runProbe()
							log(`probe run: ${lines} lines`)
							copyLog()
						}}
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

				<Text style={s.foot}>Custom Profile 1.0.6</Text>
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
