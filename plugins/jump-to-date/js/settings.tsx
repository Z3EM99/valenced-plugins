/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's page, drawn with Discord's own settings rows so it follows
 * whatever theme the app is on: the entry point switch, the week start, and the
 * log he sends back when something does not work on his build.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { Settings, WeekStart } from './store'
import type { PluginApi } from '@valenced/plugins/types'

const { Stack, TableRadioGroup, TableRadioRow, TableRow, TableRowGroup, TableSwitchRow } =
	Design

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

const WEEK_OPTIONS: Array<[WeekStart, string]> = [
	['sat', 'Saturday'],
	['sun', 'Sunday'],
	['mon', 'Monday'],
]

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()
	const calendarIcon = iconName(['CalendarIcon', 'ClockIcon', 'TimerIcon'])

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup
					title="Where it opens from"
					description="The calendar opens on the chat you have open."
				>
					<TableSwitchRow
						icon={
							calendarIcon ? <TableRowAssetIcon name={calendarIcon} /> : undefined
						}
						label="Button in the chat header"
						subLabel="A calendar button beside the name of the chat, above the messages."
						value={current.headerButton}
						onValueChange={value => update({ headerButton: value })}
					/>
				</TableRowGroup>

				<TableRowGroup
					title="Week starts on"
					description="Which day the calendar's first column is."
				>
					<TableRadioGroup
						value={current.weekStart}
						onChange={value => update({ weekStart: value as WeekStart })}
					>
						{WEEK_OPTIONS.map(([value, label]) => (
							<TableRadioRow key={value} label={label} value={value} />
						))}
					</TableRadioGroup>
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
