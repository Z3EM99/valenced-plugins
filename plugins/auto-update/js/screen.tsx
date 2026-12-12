/**
 * The plugin's own page, opened from its row in Settings: the switches, the
 * blacklist, what the last check found, and the three buttons.
 */

import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import BlacklistScreen from './blacklist'
import { ago, buildLog, clockTime } from './log'
import { listInstalled, type Entry } from './native'
import { paletteFor, type Palette } from './palette'
import { BLACKLIST_ROUTE } from './routes'
import { VERSION } from './settings'
import { getStorageError, updateSettings } from './store'
import { Page, Section, Toggle, useSettings } from './ui'
import { check, reloadNow, status } from './updater'

interface Nav {
	navigate?: (name: string) => void
}

function Button({
	label,
	onPress,
	palette,
}: {
	label: string
	onPress: () => void
	palette: Palette
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			style={{
				alignItems: 'center',
				backgroundColor: palette.card,
				borderRadius: 12,
				height: 48,
				justifyContent: 'center',
				marginTop: 10,
			}}
		>
			<Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
				{label}
			</Text>
		</Pressable>
	)
}

function InfoRow({
	label,
	sub,
	value,
	palette,
	last,
}: {
	label: string
	sub?: string
	value: string
	palette: Palette
	last?: boolean
}) {
	return (
		<View
			style={{
				alignItems: 'center',
				borderBottomColor: palette.line,
				borderBottomWidth: last ? 0 : 1,
				flexDirection: 'row',
				minHeight: 54,
				paddingHorizontal: 14,
				paddingVertical: 8,
			}}
		>
			<View style={{ flex: 1 }}>
				<Text style={{ color: palette.text, fontSize: 16 }}>{label}</Text>
				{sub ? (
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>{sub}</Text>
				) : null}
			</View>
			<Text style={{ color: palette.muted, fontSize: 14, marginLeft: 10 }}>{value}</Text>
		</View>
	)
}

export default function SettingsScreen({ navigation }: { navigation?: Nav }) {
	const settings = useSettings()
	const palette = paletteFor()
	const [entries, setEntries] = useState<Entry[] | null>(null)
	const [inline, setInline] = useState(false)
	const [notice, setNotice] = useState('')
	const [, setTick] = useState(0)

	// Keeps "2 min ago" honest without a store write every minute.
	useEffect(() => {
		const timer = setInterval(() => setTick(value => value + 1), 15000)
		return () => clearInterval(timer)
	}, [])

	const lastCheck = status.lastCheck || settings.lastCheck || 0

	useEffect(() => {
		let alive = true
		listInstalled()
			.then(list => {
				if (alive) setEntries(list)
			})
			.catch(() => {
				if (alive) setEntries([])
			})
		return () => {
			alive = false
		}
	}, [lastCheck, settings.blacklist.length])

	const total = entries?.length ?? 0
	const blacklisted = settings.blacklist.length
	const storageError = getStorageError()

	const openBlacklist = () => {
		if (navigation?.navigate) navigation.navigate(BLACKLIST_ROUTE)
		else setInline(true)
	}

	const runCheck = () => {
		setNotice('Checking…')
		void check()
			.then(result => setNotice(result))
			.catch(error => setNotice(String(error)))
	}

	const copyLog = () => {
		try {
			Clipboard.setString(
			buildLog({
				entries: entries ?? [],
				settings,
				result: notice || status.lastResult,
				storageError,
			}),
			)
			setNotice('Log copied')
		} catch (error) {
			setNotice(`Could not copy the log: ${String(error)}`)
		}
	}

	if (inline) return <BlacklistScreen onBack={() => setInline(false)} />

	return (
		<Page palette={palette}>
			<Section palette={palette} title="Updates">
				<Toggle
					label="Auto update"
					sub="Installs newer versions on its own"
					onChange={value => updateSettings({ enabled: value })}
					palette={palette}
					value={settings.enabled}
				/>
				<Toggle
					label="Reload when it lands"
					sub="Once per version, never a loop"
					onChange={value => updateSettings({ autoReload: value })}
					palette={palette}
					value={settings.autoReload}
				/>
				<Toggle
					label="12-hour clock"
					sub="Off shows 23:04 · on shows 11:04 PM"
					onChange={value => updateSettings({ hour12: value })}
					palette={palette}
					value={settings.hour12}
				/>
				<InfoRow
					label="Checked"
					sub="Repositories, every 15 minutes"
					value={status.checking ? 'checking…' : ago(lastCheck)}
					palette={palette}
				/>
				<InfoRow
					label="Last reload"
					last
					sub={
						settings.lastReload
							? `${settings.lastReload.name} ${settings.lastReload.version}`
							: 'Nothing yet'
					}
					value={
						settings.lastReload
							? clockTime(settings.lastReload.at, settings.hour12)
							: '—'
					}
					palette={palette}
				/>
			</Section>

			<Section palette={palette} title="Blacklist">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Blacklisted plugins"
					onPress={openBlacklist}
					style={{
						alignItems: 'center',
						flexDirection: 'row',
						minHeight: 54,
						paddingHorizontal: 14,
						paddingVertical: 8,
					}}
				>
					<View style={{ flex: 1 }}>
						<Text style={{ color: palette.text, fontSize: 16 }}>
							Blacklisted plugins
						</Text>
						<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
							{entries === null
								? 'Reading the plugin list…'
								: `${blacklisted} of ${total} never update on their own`}
						</Text>
					</View>
					<Text style={{ color: palette.muted, fontSize: 20, marginLeft: 8 }}>›</Text>
				</Pressable>
			</Section>

			<View
				style={{
					backgroundColor: palette.card,
					borderRadius: 12,
					marginTop: 18,
					padding: 14,
				}}
			>
				<Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
					How it works
				</Text>
				<Text style={{ color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
					It asks Valenced itself for updates, so a version it installs is the same
					version the app's own updater would have picked. When one lands on disk it
					reloads Discord once. Blacklisted plugins are held, so nothing installs them.
				</Text>
			</View>

			<Button label="Check for updates now" onPress={runCheck} palette={palette} />
			<Button label="Copy log" onPress={copyLog} palette={palette} />
			<Button label="Reload Discord now" onPress={reloadNow} palette={palette} />

			{notice ? (
				<Text style={{ color: palette.muted, fontSize: 12, marginTop: 10, paddingHorizontal: 4 }}>
					{notice}
				</Text>
			) : null}

			<Text
				style={{
					color: palette.red,
					fontSize: 12,
					lineHeight: 17,
					marginTop: 14,
					paddingHorizontal: 4,
				}}
			>
				A newer version from a store you added installs without asking. Blacklist the
				plugins you do not trust.
			</Text>

			<Text style={{ color: palette.muted, fontSize: 12, marginTop: 16, paddingHorizontal: 4 }}>
				{`Auto Update ${VERSION}`}
			</Text>

			{storageError ? (
				<Text style={{ color: palette.muted, fontSize: 12, marginTop: 6, paddingHorizontal: 4 }}>
					{storageError}
				</Text>
			) : null}
		</Page>
	)
}
