/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { createElement, useEffect, useRef, useState } from 'react'
import { DialogHost } from './dialog'
import { check, count, openRemove, showUpdates, subscribe, updateAll } from './flow'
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
		key: 'autoCheck',
		title: 'Check when the app starts',
		description: 'Looks for updates a few seconds after start and says how many are waiting.',
		icon: ['RetryIcon', 'RefreshIcon'],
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
		key: 'lateStart',
		title: 'Start plugins without a reload',
		description:
			'Experimental. Starts a new or updated plugin in place instead of reloading the app. Some plugins will crash the app this way.',
		icon: ['ScienceIcon', 'WrenchIcon', 'RetryIcon'],
	},
	{
		key: 'removePlugin',
		title: 'Remove a plugin',
		description: 'A row that uninstalls a plugin without a reload.',
		icon: ['TrashIcon', 'RetryIcon'],
	},
]

/** The button's styles. Built on first use, never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = StyleSheet.create({
				// Glass, full width, tall enough to be the obvious thing on the page.
				button: {
					flexDirection: 'row',
					alignItems: 'center',
					justifyContent: 'center',
					gap: 8,
					minHeight: 48,
					paddingHorizontal: 16,
					borderRadius: 16,
					backgroundColor: 'rgba(255, 255, 255, 0.12)',
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: 'rgba(255, 255, 255, 0.24)',
				},
				pressed: {
					backgroundColor: 'rgba(255, 255, 255, 0.20)',
				},
				buttonText: {
					color: '#ffffff',
					fontSize: 15,
					fontWeight: '600',
				},
				badge: {
					minWidth: 22,
					height: 20,
					paddingHorizontal: 6,
					borderRadius: 10,
					alignItems: 'center',
					justifyContent: 'center',
					backgroundColor: 'rgba(255, 255, 255, 0.18)',
				},
				badgeText: {
					color: '#ffffff',
					fontSize: 12,
					fontWeight: '700',
				},
			})
		} catch {
			styles = {}
		}
	}
	return styles
}

/**
 * The button at the top of the page: full width, glass, the count beside the words when
 * something is waiting. It is drawn here, not by the app, so it looks the same everywhere.
 */
function CheckButton() {
	const styles = getStyles()
	// The count follows the check state directly: the app's own React re-renders this component
	// the moment a check or an install changes it, so the chip can never be one step behind.
	const live = (globalThis as any)?.valenced?.react?.React
	const watched =
		typeof live?.useSyncExternalStore === 'function'
			? live.useSyncExternalStore(subscribe, count, count)
			: undefined
	const [updates, setUpdates] = useState(count())
	const [busy, setBusy] = useState(false)
	const said = useRef(false)

	useEffect(() => {
		if (typeof watched === 'number') return undefined
		return subscribe(() => setUpdates(count()))
	}, [watched])
	const waiting = typeof watched === 'number' ? watched : updates
	useEffect(() => {
		if (said.current) return
		said.current = true
		log(`page: the check button is on the page, ${count()} update(s) waiting`)
	}, [])

	const design = (Design ?? {}) as Record<string, any>
	const AppText = usable(design.Text)
	const label = busy ? 'Checking...' : 'Check for updates'

	return createElement(
		Pressable,
		{
			accessibilityRole: 'button',
			accessibilityLabel: 'Check for updates',
			onPress: () => {
				if (busy) return
				setBusy(true)
				log('page: the check button was pressed')
				void check(true).finally(() => {
					setUpdates(count())
					setBusy(false)
					log(`page: the check finished, ${count()} update(s) waiting`)
				})
			},
			style: ({ pressed }: any) => [styles.button, pressed && styles.pressed],
		},
		AppText
			? createElement(AppText, { variant: 'body-md/semibold', color: 'text-strong' }, label)
			: createElement(Text, { style: styles.buttonText }, label),
		waiting > 0
			? createElement(
					View,
					{ style: styles.badge },
					AppText
						? createElement(AppText, { variant: 'body-xs/semibold', color: 'text-strong' }, String(waiting))
						: createElement(Text, { style: styles.badgeText }, String(waiting)),
				)
			: null,
	)
}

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
			{createElement(CheckButton)}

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
					onPress={() => void updateAll()}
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
			{createElement(DialogHost)}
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
