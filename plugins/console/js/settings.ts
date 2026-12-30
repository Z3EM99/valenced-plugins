/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's own page: the switch that puts Console in Discord's settings
 * list, the way into the Console itself, and the log he sends back when
 * something does not work on his build.
 *
 * The Console opens here, on this page, without asking the settings navigator
 * for a screen. The plugin's own page is the one screen that always opens on
 * his phone, so this is the way in that cannot be broken by the settings list.
 */

import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { Pressable, Text, View } from 'react-native'
import { copyLog } from './log'
import ConsoleScreen from './page'
import { ROUTE } from './row'
import { bind, update, useSettings } from './store'
import type { Settings } from './store'

type Any = Record<string, any>

function react(): Any {
	try {
		return ((valenced as unknown as Any)?.react?.React ?? {}) as Any
	} catch {
		return {}
	}
}

function h(type: Any, props?: Any, ...children: Any[]): Any {
	return react().createElement(type, props ?? null, ...children)
}

/** The navigator this page was opened in, when the app gives it one. */
function useNavigation(): Any {
	try {
		const navigation = (ReactNavigationNative as unknown as { useNavigation?: () => Any })
			?.useNavigation?.()
		return navigation && typeof navigation.navigate === 'function' ? navigation : undefined
	} catch {
		return undefined
	}
}

export default function SettingsComponent({ api }: { api: Any }): Any {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const R = react()
	const [view, setView] = R.useState('settings')
	const current = useSettings()
	useNavigation()
	const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

	if (view === 'console') {
		return h(
			View,
			{ style: { flex: 1 } },
			h(
				Pressable,
				{
					onPress: () => setView('settings'),
					accessibilityRole: 'button',
					style: {
						alignItems: 'center',
						borderBottomColor: 'rgba(128, 128, 128, 0.25)',
						borderBottomWidth: 1,
						flexDirection: 'row',
						paddingHorizontal: 12,
						paddingVertical: 10,
					},
				},
				h(Text, { style: { fontSize: 15, fontWeight: '600' } }, '‹ Settings'),
			),
			h(ConsoleScreen, {}),
		)
	}

	return h(
		Page,
		{},
		h(
			Stack,
			{ spacing: 16 },
			h(
				TableRowGroup,
				{},
				h(TableRow, {
					icon: h(TableRowAssetIcon, { name: 'WrenchIcon' }),
					label: 'Console',
					subLabel: 'The log, errors, events, network and a command line.',
					onPress: () => setView('console'),
				}),
			),
			h(
				TableRowGroup,
				{},
				h(TableSwitchRow, {
					label: 'Capture request details',
					subLabel: 'Headers, bodies and responses in the Network tab.',
					value: current.details,
					onValueChange: (value: boolean) => update({ details: value }),
				}),
			),
			h(
				TableRowGroup,
				{},
				h(TableSwitchRow, {
					label: 'Row in Settings',
					subLabel: 'Opens Console from Settings > Valenced, without going through the plugin list.',
					value: current.row,
					onValueChange: (value: boolean) => update({ row: value }),
				}),
			),
			h(
				TableRowGroup,
				{},
				h(TableRow, {
					icon: h(TableRowAssetIcon, { name: 'CopyIcon' }),
					label: 'Copy log',
					subLabel: "Puts the plugin's recent lines on the clipboard",
					onPress: copyLog,
				}),
			),
		),
	)
}

export type { Settings }
