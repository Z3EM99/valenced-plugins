/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ImageIcon" />}
						label="Profile Actions"
						subLabel="Buttons under the name on any profile."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ImageIcon" />}
						label="الصورة"
						subLabel="Opens the full-size avatar; long-press it in the browser to save."
						value={Boolean(settings.avatar)}
						onValueChange={value => update({ avatar: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ImageIcon" />}
						label="الغلاف"
						subLabel="Opens the full-size banner the same way."
						value={Boolean(settings.banner)}
						onValueChange={value => update({ banner: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="الآي دي"
						subLabel="Copies the numeric user id."
						value={Boolean(settings.id)}
						onValueChange={value => update({ id: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="اللينك"
						subLabel="Copies discord.com/users/... for this person."
						value={Boolean(settings.link)}
						onValueChange={value => update({ link: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						subLabel="Puts the plugin's recent lines on the clipboard"
						onPress={copyLog}
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}
