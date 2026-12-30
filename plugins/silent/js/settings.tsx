/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Pressable, Text, View } from 'react-native'
import { iconName } from './icons'
import { copyLog, log } from './log'
import { FEATURE_ROWS } from './rows'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

/**
 * The plugin's page, drawn with Discord's own settings components so it follows
 * whatever theme the app is on: one switch row per feature, and a row that
 * copies the log.
 *
 * Everything the page needs from the app is read while the page is being drawn,
 * never while the script is being loaded. A module that is not registered yet
 * would otherwise be kept as undefined, and the page would throw the moment it
 * is opened, because a component that is undefined cannot be drawn. If the
 * app's rows are not there at all, the same switches are drawn with plain views
 * so the page still works.
 */

/** What a client module hands back for itself, when the loader can be asked. */
const LIVE = Symbol.for('valenced.live')

function live(value: unknown): unknown {
	try {
		const peek = (value as Record<symbol, unknown>)?.[LIVE]
		return typeof peek === 'function' ? peek() : value
	} catch {
		return undefined
	}
}

/**
 * The value only when the app really has it: a component, or a plain view name.
 * Anything else, including undefined, is refused so nothing undefined is drawn.
 */
function usable<T>(value: T): T | undefined {
	const real = live(value)
	if (typeof real === 'function') return value
	if (typeof real === 'string' && real.length > 0) return value
	if (typeof real === 'object' && real !== null) return value
	return undefined
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()

	const design = (Design ?? {}) as Record<string, unknown>
	const PageView = usable(Page)
	const Icon = usable(TableRowAssetIcon)
	const Stack = usable(design.Stack)
	const TableRow = usable(design.TableRow)
	const TableRowGroup = usable(design.TableRowGroup)
	const TableSwitchRow = usable(design.TableSwitchRow)

	const icon = (names: string[]) => {
		const name = iconName(names)
		return name && Icon ? <Icon name={name} /> : undefined
	}

	if (PageView && Stack && TableRow && TableRowGroup && TableSwitchRow) {
		return (
			<PageView>
				<Stack spacing={24}>
					<TableRowGroup>
						{FEATURE_ROWS.map(row => (
							<TableSwitchRow
								key={row.key}
								icon={icon(row.icons)}
								label={row.title}
								subLabel={row.description}
								value={Boolean(settings[row.key])}
								onValueChange={value =>
									update({ [row.key]: value } as Partial<Settings>)
								}
							/>
						))}
					</TableRowGroup>

					<TableRowGroup>
						<TableRow
							icon={icon(['CopyIcon'])}
							label="Copy log"
							subLabel="Puts the plugin's recent lines on the clipboard"
							onPress={copyLog}
						/>
					</TableRowGroup>
				</Stack>
			</PageView>
		)
	}

	// The app's own rows are not available here, so the same switches are drawn plainly.
	const View_ = usable(View)
	const Text_ = usable(Text)
	const Pressable_ = usable(Pressable)
	if (!View_ || !Text_ || !Pressable_) {
		log('the settings page could not find the app rows or the plain views, so it draws nothing')
		return null
	}

	return (
		<View_ style={{ padding: 16, gap: 12 }}>
			{FEATURE_ROWS.map(row => (
				<Pressable_
					key={row.key}
					onPress={() =>
						update({ [row.key]: !settings[row.key] } as Partial<Settings>)
					}
					style={{ paddingVertical: 8 }}
				>
					<Text_>{`${row.title}: ${settings[row.key] ? 'on' : 'off'}`}</Text_>
					<Text_>{row.description}</Text_>
				</Pressable_>
			))}
			<Pressable_ onPress={copyLog} style={{ paddingVertical: 8 }}>
				<Text_>Copy log</Text_>
			</Pressable_>
		</View_>
	)
}
