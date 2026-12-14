/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { iconName } from './icons'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

/**
 * The plugin's page, drawn with Discord's own settings components so it follows
 * whatever theme the app is on: one switch row, and a row that copies the log.
 */

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

const icon = iconName([
	'PaintPaletteIcon',
	'PaintbrushThinIcon',
	'PaletteIcon',
	'BrushIcon',
])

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
						icon={icon ? <TableRowAssetIcon name={icon} /> : undefined}
						label="Role Text Color"
						subLabel="Message text takes the colour of its author's top role."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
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
