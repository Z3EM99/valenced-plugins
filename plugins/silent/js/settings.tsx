/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { iconName } from './icons'
import { copyLog } from './log'
import { FEATURE_ROWS } from './rows'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

/**
 * The plugin's page, drawn with Discord's own settings components so it follows
 * whatever theme the app is on: one switch row per feature, and a row that
 * copies the log.
 */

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
					{FEATURE_ROWS.map(row => {
						const name = iconName(row.icons)
						return (
							<TableSwitchRow
								key={row.key}
								icon={name ? <TableRowAssetIcon name={name} /> : undefined}
								label={row.title}
								subLabel={row.description}
								value={Boolean(settings[row.key])}
								onValueChange={value =>
									update({ [row.key]: value } as Partial<Settings>)
								}
							/>
						)
					})}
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
