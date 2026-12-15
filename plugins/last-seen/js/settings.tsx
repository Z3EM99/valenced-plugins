/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { copyLog, log } from './log'
import { clearHistory } from './presence'
import { DAY_CHOICES, bind, update, useSettings } from './store'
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

	const nextDays = () => {
		const index = DAY_CHOICES.indexOf(settings.days)
		const value = DAY_CHOICES[(index + 1) % DAY_CHOICES.length]
		update({ days: value })
		log(`history kept for ${value} days`)
	}

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="EyeIcon" />}
						label="Last seen"
						subLabel="Shows when a contact was last online, in the places below."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="TextIcon" />}
						label="In the DM header"
						subLabel="The line under the name at the top of a DM."
						value={Boolean(settings.header)}
						onValueChange={value => update({ header: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ChatIcon" />}
						label="Above the message bar"
						subLabel="A thin line, right aligned, just above where you type."
						value={Boolean(settings.strip)}
						onValueChange={value => update({ strip: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ChatIcon" />}
						label="In the DM list"
						subLabel="Under each name in the list of your direct messages."
						value={Boolean(settings.list)}
						onValueChange={value => update({ list: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="EyeIcon" />}
						label="On a profile"
						subLabel="A row under the name when you open someone's profile."
						value={Boolean(settings.profile)}
						onValueChange={value => update({ profile: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ReactionIcon" />}
						label="Green dot"
						subLabel="Marks a contact who is available right now."
						value={Boolean(settings.dot)}
						onValueChange={value => update({ dot: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="RefreshIcon" />}
						label="How long to keep it"
						subLabel={`${settings.days} days. Older times are dropped.`}
						onPress={nextDays}
					/>
					<TableRow
						icon={<TableRowAssetIcon name="TrashIcon" />}
						label="Clear stored history"
						subLabel="Forgets every time this phone recorded."
						onPress={clearHistory}
					/>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						subLabel="Puts the plugin's recent lines on the clipboard"
						onPress={copyLog}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="InfoIcon" />}
						label="What it can and cannot know"
						subLabel="Times start from the moment the plugin is installed; nothing older exists on this phone. Someone who hides their status reads as offline, so their line shows the last time they were visible."
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}
