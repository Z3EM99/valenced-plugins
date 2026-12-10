import { TableRowAssetIcon } from '@valenced/components'
import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { status, statusLabel, type Settings } from './state'
import type { PluginApi } from '@valenced/plugins/types'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	const settings = api.jsonStorage.use()
	const [, tick] = useState(0)

	// The patches report back while the app starts, so the page re-reads them.
	useEffect(() => {
		const timer = setInterval(() => tick(n => n + 1), 1000)
		return () => clearInterval(timer)
	}, [])

	const enabled = settings?.enabled ?? true

	return (
		<Page>
			<ScrollView>
				<Stack spacing={24}>
					<TableRowGroup title="Free Appearance" hasIcons>
						<TableSwitchRow
							icon={<TableRowAssetIcon name="PaintPaletteIcon" />}
							label="Unlock Nitro themes"
							subLabel="The colour themes in Appearance stop asking for Nitro and apply on this phone."
							value={enabled}
							onValueChange={value => api.jsonStorage.set({ enabled: value })}
						/>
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
										typeof status.lastPreset === 'number'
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
