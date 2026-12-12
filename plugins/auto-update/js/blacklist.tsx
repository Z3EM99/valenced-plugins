/**
 * The picker the Blacklist row opens: every plugin and theme he installed, with
 * a switch each. Switched on means it never updates on its own.
 */

import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { listInstalled, type Entry } from './native'
import { paletteFor, type Palette } from './palette'
import { updateSettings } from './store'
import { syncHolds } from './updater'
import { useSettings } from './ui'

const Icon = TableRowAssetIcon as unknown as (props: {
	icon?: string
	size?: number
	tintColor?: string
}) => ReactElement | null

function Row({
	entry,
	on,
	onToggle,
	palette,
	last,
}: {
	entry: Entry
	on: boolean
	onToggle: (next: boolean) => void
	palette: Palette
	last: boolean
}) {
	return (
		<Pressable
			accessibilityRole="switch"
			accessibilityState={{ checked: on }}
			accessibilityLabel={`${entry.name}, ${on ? 'never updates' : 'updates on its own'}`}
			onPress={() => onToggle(!on)}
			style={{
				alignItems: 'center',
				borderBottomColor: palette.line,
				borderBottomWidth: last ? 0 : 1,
				flexDirection: 'row',
				minHeight: 52,
				paddingHorizontal: 14,
				paddingVertical: 8,
			}}
		>
			<View
				style={{
					alignItems: 'center',
					height: 22,
					justifyContent: 'center',
					marginRight: 13,
					width: 22,
				}}
			>
				<Icon icon={entry.icon} size={22} tintColor={palette.text} />
			</View>
			<View style={{ flex: 1 }}>
				<Text
					numberOfLines={1}
					style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}
				>
					{entry.name}
				</Text>
				<Text numberOfLines={1} style={{ color: palette.muted, fontSize: 12, marginTop: 1 }}>
					{`v${entry.version} · by ${entry.author || 'unknown'}`}
				</Text>
			</View>
			<View
				style={{
					backgroundColor: on ? palette.blue : palette.line,
					borderRadius: 12,
					height: 24,
					marginLeft: 10,
					width: 40,
				}}
			>
				<View
					style={{
						backgroundColor: '#ffffff',
						borderRadius: 9,
						height: 18,
						left: on ? 19 : 3,
						position: 'absolute',
						top: 3,
						width: 18,
					}}
				/>
			</View>
		</Pressable>
	)
}

function Group({
	title,
	entries,
	blacklist,
	onToggle,
	palette,
}: {
	title: string
	entries: Entry[]
	blacklist: string[]
	onToggle: (id: string, next: boolean) => void
	palette: Palette
}) {
	if (!entries.length) return null
	return (
		<View style={{ marginTop: 18 }}>
			<View
				style={{
					flexDirection: 'row',
					justifyContent: 'space-between',
					marginBottom: 8,
					marginLeft: 4,
					marginRight: 4,
				}}
			>
				<Text
					style={{
						color: palette.muted,
						fontSize: 12,
						fontWeight: '700',
						letterSpacing: 0.4,
						textTransform: 'uppercase',
					}}
				>
					{title}
				</Text>
				<Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>
					{entries.length}
				</Text>
			</View>
			<View style={{ backgroundColor: palette.card, borderRadius: 12, overflow: 'hidden' }}>
				{entries.map((entry, index) => (
					<Row
						key={entry.id}
						entry={entry}
						last={index === entries.length - 1}
						on={blacklist.includes(entry.id)}
						onToggle={next => onToggle(entry.id, next)}
						palette={palette}
					/>
				))}
			</View>
		</View>
	)
}

export default function BlacklistScreen({ onBack }: { onBack?: () => void }) {
	const settings = useSettings()
	const palette = paletteFor()
	const [entries, setEntries] = useState<Entry[] | null>(null)
	const [error, setError] = useState('')

	useEffect(() => {
		let alive = true
		listInstalled()
			.then(list => {
				if (alive) setEntries(list)
			})
			.catch(failure => {
				if (alive) setError(String(failure))
			})
		return () => {
			alive = false
		}
	}, [])

	const toggle = (id: string, next: boolean) => {
		const blacklist = next
			? [...settings.blacklist, id]
			: settings.blacklist.filter(entry => entry !== id)
		updateSettings({ blacklist })
		void syncHolds({ ...settings, blacklist }).catch(() => {})
	}

	const plugins = (entries ?? []).filter(entry => entry.kind === 'plugin')
	const themes = (entries ?? []).filter(entry => entry.kind === 'theme')
	const total = (entries ?? []).length

	return (
		<View style={{ backgroundColor: palette.bg, flex: 1 }}>
			{onBack ? (
				<View
					style={{
						alignItems: 'center',
						flexDirection: 'row',
						height: 52,
						paddingHorizontal: 12,
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={12}
						onPress={onBack}
						style={{ alignItems: 'center', justifyContent: 'center', width: 26 }}
					>
						<Text style={{ color: palette.text, fontSize: 26, lineHeight: 30 }}>‹</Text>
					</Pressable>
					<Text
						style={{
							color: palette.text,
							fontSize: 20,
							fontWeight: '700',
							marginLeft: 8,
						}}
					>
						Blacklist
					</Text>
				</View>
			) : null}

			<ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }}>
				<Text
					style={{
						color: palette.muted,
						fontSize: 12,
						lineHeight: 17,
						marginTop: onBack ? 0 : 10,
						paddingHorizontal: 4,
					}}
				>
					Switched on keeps a plugin out of auto update. It still shows the update in
					Plugins Information.
				</Text>

				{entries === null ? (
					<Text style={{ color: palette.muted, fontSize: 13, marginTop: 18, paddingHorizontal: 4 }}>
						{error ? `The plugin list could not be read: ${error}` : 'Reading the plugin list…'}
					</Text>
				) : null}

				<Group
					title="Plugins"
					entries={plugins}
					blacklist={settings.blacklist}
					onToggle={toggle}
					palette={palette}
				/>
				<Group
					title="Themes"
					entries={themes}
					blacklist={settings.blacklist}
					onToggle={toggle}
					palette={palette}
				/>

				{entries && entries.length ? (
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 16, paddingHorizontal: 4 }}>
						{`${settings.blacklist.length} blacklisted of ${total}`}
					</Text>
				) : null}
			</ScrollView>
		</View>
	)
}
