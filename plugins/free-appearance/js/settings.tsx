import { TableRowAssetIcon } from '@valenced/components'
import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { runtime, status, statusLabel, type Settings } from './state'
import type { PluginApi } from '@valenced/plugins/types'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const DEFAULT_COLORS = ['#1e1b4b', '#4c1d95', '#0b0b12']

const isHex = (value: string) => /^#?[0-9a-fA-F]{6}$/.test(value.trim())

const normalise = (value: string) => {
	const trimmed = value.trim()
	return trimmed.startsWith('#') ? trimmed : `#${trimmed}`
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	const settings = api.jsonStorage.use()
	const [, tick] = useState(0)
	const [draft, setDraft] = useState<string[] | undefined>(undefined)

	// The patches report back while the app starts, so the page re-reads them.
	useEffect(() => {
		const timer = setInterval(() => tick(n => n + 1), 1000)
		return () => clearInterval(timer)
	}, [])

	const enabled = settings?.enabled ?? true
	const paintSettings = settings?.paintSettings ?? true
	const custom = settings?.custom || undefined
	const colors = draft ?? (custom ? custom.colors : DEFAULT_COLORS)
	const ready = colors.every(isHex)

	const save = () => {
		if (!ready) return
		const next = colors.map(normalise)
		setDraft(next)
		api.jsonStorage.set({
			custom: {
				colors: next,
				gradientAngle: custom?.gradientAngle ?? 0,
				baseMix: custom?.baseMix ?? 0.5,
				baseTheme: custom?.baseTheme ?? 'dark',
			},
			preset: false,
		})
		setTimeout(() => runtime.apply?.(), 100)
	}

	const remove = () => {
		setDraft(undefined)
		api.jsonStorage.set({ custom: false })
		setTimeout(() => runtime.restore?.(), 100)
	}

	return (
		<Page>
			<ScrollView>
				<Stack spacing={24}>
					<TableRowGroup title="Free Appearance" hasIcons>
						<TableSwitchRow
							icon={<TableRowAssetIcon name="PaintPaletteIcon" />}
							label="Unlock Nitro themes"
							subLabel="The colour themes in Appearance stop asking for Nitro and apply on this phone. Turning this off puts Discord's own theme back."
							value={enabled}
							onValueChange={value => api.jsonStorage.set({ enabled: value })}
						/>
						<TableSwitchRow
							icon={<TableRowAssetIcon name="PaintPaletteIcon" />}
							label="Theme in Settings too"
							subLabel="Paint the Settings screens with the colour of the theme, not just the chat screens."
							value={paintSettings}
							onValueChange={value => api.jsonStorage.set({ paintSettings: value })}
						/>
					</TableRowGroup>

					<TableRowGroup title="Your own theme">
						<TableRow
							label="Build one from your colours"
							subLabel="Three colours, top to bottom. Saving puts it in Appearance next to the presets, as your own theme."
						/>
						<View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
							<View style={{ flexDirection: 'row', height: 64, borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
								{colors.map((color, index) => (
									<View
										key={`${index}-${color}`}
										style={{ flex: 1, backgroundColor: isHex(color) ? normalise(color) : '#2b2d31' }}
									/>
								))}
							</View>
							{colors.map((color, index) => (
								<TextInput
									key={index}
									value={color}
									onChangeText={value => {
										const next = [...colors]
										next[index] = value
										setDraft(next)
									}}
									placeholder={index === 0 ? 'Top colour, #1e1b4b' : index === 1 ? 'Middle colour' : 'Bottom colour'}
									placeholderTextColor="#80848e"
									autoCapitalize="none"
									autoCorrect={false}
									style={{
										color: '#f2f3f5',
										backgroundColor: '#1e1f22',
										borderRadius: 8,
										paddingHorizontal: 12,
										paddingVertical: 10,
										marginBottom: 8,
										fontFamily: 'monospace',
									}}
								/>
							))}
							<View style={{ flexDirection: 'row', gap: 8 }}>
								<Pressable
									onPress={save}
									style={{
										flex: 1,
										backgroundColor: ready ? '#5865f2' : '#3c3f45',
										borderRadius: 8,
										paddingVertical: 12,
										alignItems: 'center',
									}}
								>
									<Text style={{ color: '#ffffff', fontWeight: '600' }}>
										{custom ? 'Update my theme' : 'Save my theme'}
									</Text>
								</Pressable>
								{custom ? (
									<Pressable
										onPress={remove}
										style={{
											backgroundColor: '#2b2d31',
											borderRadius: 8,
											paddingVertical: 12,
											paddingHorizontal: 16,
											alignItems: 'center',
										}}
									>
										<Text style={{ color: '#f2f3f5' }}>Remove</Text>
									</Pressable>
								) : null}
							</View>
							{!ready ? (
								<Text style={{ color: '#f0b232', marginTop: 8 }}>
									Each colour needs six hex digits, like 1e1b4b.
								</Text>
							) : null}
						</View>
					</TableRowGroup>

					<TableRowGroup title="What this does">
						<TableRow
							label="Colour themes"
							subLabel="Pick one in Appearance and it applies straight away. It stays after you close the app."
						/>
						<TableRow
							label="This phone only"
							subLabel="The theme is kept on the device. It is not saved to your Discord account, so other phones and the desktop app keep their own look."
						/>
						<TableRow
							label="Other people"
							subLabel="Nobody else sees your app theme. It only changes how Discord looks for you."
						/>
					</TableRowGroup>

					<TableRowGroup title="Still needs Nitro">
						<TableRow
							label="Profile theme, banner, animated avatar"
							subLabel="Discord stores these on your account and checks Nitro when you set them. A plugin cannot get past that."
						/>
						<TableRow
							label="Per-server profiles"
							subLabel="Same reason: the profile itself lives on Discord's side."
						/>
					</TableRowGroup>

					<TableRowGroup title="On this build">
						<TableRow
							label="Theme check"
							subLabel="The Nitro check behind the colour themes."
							trailing={<TableRow.TrailingText text={statusLabel(status.catalog)} />}
						/>
						<TableRow
							label="Lock on the theme list"
							subLabel="The lock drawn over each Nitro theme."
							trailing={<TableRow.TrailingText text={statusLabel(status.themePicker)} />}
						/>
						<TableRow
							label="Theme actions"
							subLabel="Where Discord applies the picked theme."
							trailing={<TableRow.TrailingText text={statusLabel(status.themeActions)} />}
						/>
						<TableRow
							label="Saved setting"
							subLabel="Reports the picked theme where Discord reads it back."
							trailing={<TableRow.TrailingText text={statusLabel(status.themeSetting)} />}
						/>
						<TableRow
							label="Theme source"
							subLabel="Where the app reads the theme it draws."
							trailing={<TableRow.TrailingText text={statusLabel(status.themeSource)} />}
						/>
						<TableRow
							label="Settings colour"
							subLabel="The colour the Settings screens are painted with."
							trailing={<TableRow.TrailingText text={statusLabel(status.settingsPaint)} />}
						/>
						<TableRow
							label="Account sync"
							subLabel="Stops the theme being sent to your account."
							trailing={<TableRow.TrailingText text={statusLabel(status.syncGuard)} />}
						/>
						<TableRow
							label="Theme keeper"
							subLabel="Puts the theme back if anything clears it."
							trailing={<TableRow.TrailingText text={statusLabel(status.themeKeeper)} />}
						/>
						<TableRow
							label="Saved theme"
							subLabel="The colour theme put back when the app starts."
							trailing={
								<TableRow.TrailingText
									text={
										custom
											? 'Your own'
											: typeof status.lastPreset === 'number'
												? `Theme ${status.lastPreset + 1}`
												: 'None'
									}
								/>
							}
						/>
					</TableRowGroup>
				</Stack>
			</ScrollView>
		</Page>
	)
}
