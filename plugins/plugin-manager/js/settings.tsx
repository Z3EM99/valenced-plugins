/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { check, openRemove, openUpdates } from './flow'
import { iconName } from './icons'
import { copyLog, log } from './log'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const SWITCHES: Array<{
	key: keyof Settings
	title: string
	description: string
	/** In order: the first of these this build has is the one drawn. */
	icon: string[]
}> = [
	{
		key: 'button',
		title: 'Check for updates button',
		description: 'Shows the button at the top of the plugins list.',
		icon: ['RetryIcon', 'RefreshIcon'],
	},
	{
		key: 'count',
		title: 'Show the count',
		description: 'Puts how many plugins can be updated on the button.',
		icon: ['NumberBadgeIcon', 'ListBulletsIcon', 'RetryIcon'],
	},
	{
		key: 'checkOnOpen',
		title: 'Check when the list opens',
		description: 'Looks once by itself, the first time you open the plugins list.',
		icon: ['EyeIcon', 'ScienceIcon', 'RetryIcon'],
	},
	{
		key: 'reloadAfterUpdate',
		title: 'Reload after updating',
		description: 'Does the reload itself once the updates are on disk.',
		icon: ['RetryIcon', 'RefreshIcon'],
	},
	{
		key: 'askBeforeReload',
		title: 'Ask before reloading',
		description: 'One confirm, then the app restarts.',
		icon: ['CircleQuestionIcon', 'CircleInformationIcon', 'RetryIcon'],
	},
	{
		key: 'recovery',
		title: 'Recovery shortcut',
		description: 'A row that opens Recovery Options in one tap.',
		icon: ['ShieldIcon', 'LockIcon', 'RetryIcon'],
	},
	{
		key: 'installFile',
		title: 'Install from file',
		description: 'A row that installs a plugin ZIP from the phone.',
		icon: ['PlusIcon', 'PlusLargeIcon', 'DownloadIcon'],
	},
	{
		key: 'removePlugin',
		title: 'Remove a plugin',
		description: 'A row that uninstalls a plugin without a reload.',
		icon: ['TrashIcon', 'RetryIcon'],
	},
]

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	// Read here, not while the script loads: a client that is not ready yet must not break it.
	const { Stack, TableRow, TableRowGroup, TableSwitchRow } = (Design ?? {}) as any
	if (!Stack || !TableRowGroup || !TableSwitchRow || !TableRow) {
		log('the settings page could not find the settings rows, so it draws nothing')
		return null
	}
	const current = useSettings()

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					{SWITCHES.map(row => {
						const name = iconName(row.icon)
						return (
						<TableSwitchRow
							key={row.key}
							icon={name ? <TableRowAssetIcon name={name} /> : undefined}
							label={row.title}
							subLabel={row.description}
							value={Boolean(current[row.key])}
							onValueChange={value =>
								update({ [row.key]: value } as Partial<Settings>)
							}
						/>
						)
					})}
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="RetryIcon" />}
						label="Check now"
						subLabel="Looks through every plugin you have"
						onPress={() => void check(true)}
					/>
					<TableRow
						icon={<TableRowAssetIcon name="DownloadIcon" />}
						label="Update what is waiting"
						subLabel="Opens the list of updates"
						onPress={() => openUpdates()}
					/>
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
