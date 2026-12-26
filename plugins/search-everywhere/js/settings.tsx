/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The plugin's page, drawn with Discord's own settings rows so it follows
 * whatever theme the app is on: the two switches he asked for, and the log he
 * sends back when something does not work on his build. Nothing else is on it.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { Settings } from './store'
import type { PluginApi } from '@valenced/plugins/types'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

/** The first of Discord's icon names this build actually has. */
function iconName(names: string[]): string | undefined {
	for (const name of names) {
		try {
			if (lookupGeneratedIconComponent(name)) return name
		} catch {
			// Try the next name.
		}
	}
	return undefined
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()
	const serverIcon = iconName(['GlobeEarthIcon', 'GlobeIcon', 'ServerIcon'])
	const dmIcon = iconName(['ChatBubbleIcon', 'MessageIcon', 'ChatIcon'])

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={serverIcon ? <TableRowAssetIcon name={serverIcon} /> : undefined}
						label="Servers"
						value={current.servers}
						onValueChange={value => update({ servers: value })}
					/>
					<TableSwitchRow
						icon={dmIcon ? <TableRowAssetIcon name={dmIcon} /> : undefined}
						label="DMs"
						value={current.dms}
						onValueChange={value => update({ dms: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						onPress={copyLog}
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}
