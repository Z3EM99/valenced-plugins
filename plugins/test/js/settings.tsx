/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { iconName } from './icons'
import { copyLog } from './log'
import { VARIANT } from './rows'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const { Stack, TableRow, TableRowGroup, TableSwitchRow, Text } = Design

const icon = iconName([
	'BeakerIcon',
	'FlaskIcon',
	'ScienceIcon',
	'WrenchIcon',
	'PaintPaletteIcon',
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
						label="Colour the message text"
						subLabel={`This build tries: ${VARIANT}.`}
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
				</TableRowGroup>

				<Text variant="text-sm/medium" color="text-muted">
					Open a server chat, then Copy log here. The log says what this build
					did to each row.
				</Text>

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
