/**
 * The plugin's own page, opened from the gear on the Plugins page: the switch
 * that keeps the Extensions row in Settings, and the log he sends back when
 * something does not work on his build. Nothing else is on it.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { copyLog } from './log'
import { applyRow } from './row'
import { update, useSettings } from './store'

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

export default function SettingsScreen() {
	const current = useSettings()
	const gearIcon = iconName(['SettingsIcon', 'CogIcon'])

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={gearIcon ? <TableRowAssetIcon name={gearIcon} /> : undefined}
						label="Extensions in Settings"
						value={current.enabled}
						onValueChange={value => {
							update({ enabled: value })
							applyRow(value)
						}}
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
