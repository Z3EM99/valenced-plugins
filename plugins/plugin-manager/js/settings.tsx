/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { check, openRemove, openUpdates } from './flow'
import { iconName } from './icons'
import { copyLog, log } from './log'
import { usable } from './live'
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
		key: 'installFile',
		title: 'Install from file',
		description: 'A row that installs a plugin ZIP from the phone.',
		icon: ['PlusIcon', 'PlusLargeIcon', 'DownloadIcon'],
	},
	{
		key: 'registryDump',
		title: 'Log every settings page',
		description: 'Writes the app\'s whole settings registry into the log, one line each.',
		icon: ['ListBulletsIcon', 'RetryIcon'],
	},
	{
		key: 'removePlugin',
		title: 'Remove a plugin',
		description: 'A row that uninstalls a plugin without a reload.',
		icon: ['TrashIcon', 'RetryIcon'],
	},
]

/** Room under the last row, so it clears the navigation bar and the gesture area. */
const BOTTOM_ROOM = 72

/**
 * The plugin's page.
 *
 * The app's page does not scroll by itself, so the rows sit in a scroll view of their own, with
 * room under them: without it the rows past the fold cannot be reached at all. Everything the page
 * needs from the app is read while it is being drawn, never while the script loads, and nothing the
 * app does not actually have is drawn.
 */
export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()

	const design = (Design ?? {}) as Record<string, unknown>
	const PageView = usable(Page)
	const Icon = usable(TableRowAssetIcon)
	const Scroll = usable(ScrollView)
	const Stack = usable(design.Stack)
	const TableRow = usable(design.TableRow)
	const TableRowGroup = usable(design.TableRowGroup)
	const TableSwitchRow = usable(design.TableSwitchRow)

	if (!PageView || !Stack || !TableRow || !TableRowGroup || !TableSwitchRow) {
		log('the settings page could not find the app rows, so it draws nothing')
		return null
	}

	const icon = (names: string[]) => {
		const name = iconName(names)
		return name && Icon ? <Icon name={name} /> : undefined
	}

	const rows = (
		<Stack spacing={24}>
			<TableRowGroup>
				{SWITCHES.map(row => (
					<TableSwitchRow
						key={row.key}
						icon={icon(row.icon)}
						label={row.title}
						subLabel={row.description}
						value={Boolean(current[row.key])}
						onValueChange={value =>
							update({ [row.key]: value } as Partial<Settings>)
						}
					/>
				))}
			</TableRowGroup>

			<TableRowGroup title="Tools">
				<TableRow
					icon={icon(['RetryIcon', 'RefreshIcon'])}
					label="Check now"
					subLabel="Looks through every plugin you have"
					onPress={() => void check(true)}
				/>
				<TableRow
					icon={icon(['DownloadIcon'])}
					label="Update what is waiting"
					subLabel="Opens the list of updates"
					onPress={() => openUpdates()}
				/>
				<TableRow
					icon={icon(['CopyIcon'])}
					label="Copy log"
					subLabel="Puts the plugin's recent lines on the clipboard"
					onPress={copyLog}
				/>
			</TableRowGroup>
		</Stack>
	)

	return (
		<PageView>
			{Scroll ? (
				<Scroll contentContainerStyle={{ paddingBottom: BOTTOM_ROOM }}>
					{rows}
				</Scroll>
			) : (
				rows
			)}
		</PageView>
	)
}
