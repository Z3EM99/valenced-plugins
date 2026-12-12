/**
 * The plugin's own page, opened from the gear on the Plugins page: the four
 * themes, the clock, and which parts of the date each row shows.
 */

import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { whenOf } from './format'
import { paletteFor, themeChoices, type Palette } from './palette'
import { VERSION } from './settings'
import { getStorageError, settingsReady, updateSettings } from './store'
import { Page, Section, Toggle, useSettings } from './ui'

function ThemeRow({
	label,
	palette,
	preview,
	selected,
	onPress,
	last,
}: {
	label: string
	palette: Palette
	preview: Palette
	selected: boolean
	onPress: () => void
	last: boolean
}) {
	return (
		<Pressable
			accessibilityRole="radio"
			accessibilityState={{ selected }}
			accessibilityLabel={label}
			onPress={onPress}
			style={{
				alignItems: 'center',
				borderBottomColor: palette.line,
				borderBottomWidth: last ? 0 : 1,
				flexDirection: 'row',
				minHeight: 52,
				paddingHorizontal: 14,
			}}
		>
			<View
				style={{
					borderColor: palette.line,
					borderRadius: 6,
					borderWidth: 1,
					flexDirection: 'row',
					height: 22,
					marginRight: 12,
					overflow: 'hidden',
					width: 34,
				}}
			>
				<View style={{ backgroundColor: preview.bg, flex: 1 }} />
				<View style={{ backgroundColor: preview.card, flex: 1 }} />
			</View>
			<Text style={{ color: palette.text, flex: 1, fontSize: 16 }}>{label}</Text>
			<Text
				style={{
					color: palette.blue,
					fontSize: 15,
					fontWeight: '700',
					opacity: selected ? 1 : 0,
				}}
			>
				✓
			</Text>
		</Pressable>
	)
}

export default function SettingsScreen() {
	const settings = useSettings()
	const palette = paletteFor(settings.theme)
	const [notice, setNotice] = useState('')
	const [ready, setReady] = useState(false)
	useEffect(() => {
		let mounted = true
		void settingsReady().then(() => { if (mounted) setReady(true) })
		return () => { mounted = false }
	}, [])

	const sample = whenOf(new Date().toISOString(), settings)
	const preview = [sample.date, sample.time].filter(Boolean).join(' · ')

	const storageError = getStorageError()
	if (!ready || storageError.includes('Could not load')) return <Page palette={palette}><Text style={{ color: palette.text }}>{storageError || 'Loading settings…'}</Text></Page>

	return (
		<Page palette={palette}>
			<Section palette={palette} title="Theme">
				{themeChoices().map((choice, index) => (
					<ThemeRow
						key={choice.value}
						label={choice.label}
						last={index === themeChoices().length - 1}
						onPress={() => updateSettings({ theme: choice.value })}
						palette={palette}
						preview={choice.preview}
						selected={settings.theme === choice.value}
					/>
				))}
			</Section>

			<Section palette={palette} title="Clock">
				<Toggle
					label="24-hour clock"
					last
					onChange={value => updateSettings({ hour12: !value })}
					palette={palette}
					sub="Off shows 5:05 PM"
					value={!settings.hour12}
				/>
			</Section>

			<Section palette={palette} title="Show on each row">
				<Toggle
					label="Year"
					onChange={value => updateSettings({ showYear: value })}
					palette={palette}
					value={settings.showYear}
				/>
				<Toggle
					label="Month"
					onChange={value => updateSettings({ showMonth: value })}
					palette={palette}
					value={settings.showMonth}
				/>
				<Toggle
					label="Month as number"
					sub="Off: Oct · On: 10"
					onChange={value => updateSettings({ monthAsNumber: value })}
					palette={palette}
					value={settings.monthAsNumber}
				/>
				<Toggle
					label="Day"
					onChange={value => updateSettings({ showDay: value })}
					palette={palette}
					value={settings.showDay}
				/>
				<Toggle
					label="Hour"
					onChange={value => updateSettings({ showHour: value })}
					palette={palette}
					value={settings.showHour}
				/>
				<Toggle
					label="Minute"
					last
					onChange={value => updateSettings({ showMinute: value })}
					palette={palette}
					value={settings.showMinute}
				/>
			</Section>

			<View style={{ marginTop: 18 }}>
				<Text
					style={{
						color: palette.muted,
						fontSize: 12,
						fontWeight: '700',
						letterSpacing: 0.4,
						marginBottom: 8,
						marginLeft: 4,
						textTransform: 'uppercase',
					}}
				>
					Preview
				</Text>
				<View
					style={{
						backgroundColor: palette.card,
						borderRadius: 12,
						padding: 14,
					}}
				>
					<Text style={{ color: palette.text, fontSize: 15 }}>
						{preview || 'Nothing shown'}
					</Text>
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 6 }}>
						How the newest release time looks on the list.
					</Text>
				</View>
			</View>

			<Section palette={palette} title="Release dates">
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						updateSettings({ dates: {} })
						setNotice('Cleared. Open the list again to read them.')
					}}
					style={{
						alignItems: 'center',
						flexDirection: 'row',
						minHeight: 52,
						paddingHorizontal: 14,
					}}
				>
					<View style={{ flex: 1 }}>
						<Text style={{ color: palette.text, fontSize: 16 }}>
							Re-read release dates
						</Text>
						<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
							Forgets the saved dates and reads them from GitHub again.
						</Text>
					</View>
				</Pressable>
			</Section>

			<Text
				style={{
					color: palette.muted,
					fontSize: 12,
					marginTop: 16,
					paddingHorizontal: 4,
				}}
			>
				{`Plugins Information ${VERSION}`}
			</Text>

			{notice || storageError ? (
				<Text
					style={{
						color: palette.muted,
						fontSize: 12,
						marginTop: 6,
						paddingHorizontal: 4,
					}}
				>
					{storageError || notice}
				</Text>
			) : null}
		</Page>
	)
}
