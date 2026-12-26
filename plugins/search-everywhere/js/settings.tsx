/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The plugin's page, drawn with Discord's own settings rows so it follows
 * whatever theme the app is on: the two switches, the two lists of chats left
 * out of every search, and the log he sends back when something does not work
 * on his build. Nothing else is on it.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { copyLog } from './log'
import { bind, blockDm, blockServer, update, useSettings } from './store'
import { dmChoices, guildTargets } from './targets'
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

/** What a row with a number on it reads as. */
function counted(label: string, count: number): string {
	return count > 0 ? `${label} (${count})` : label
}

type View = 'main' | 'servers' | 'dms'

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()
	const [view, setView] = useState<View>('main')

	const serverIcon = iconName(['GlobeEarthIcon', 'GlobeIcon', 'ServerIcon'])
	const dmIcon = iconName(['ChatBubbleIcon', 'MessageIcon', 'ChatIcon'])
	const backIcon = iconName(['ChevronLeftIcon', 'ArrowLeftIcon', 'ChevronSmallLeftIcon'])

	if (view === 'servers' || view === 'dms') {
		const list =
			view === 'servers'
				? guildTargets().map(guild => ({ id: guild.id, name: guild.name }))
				: dmChoices()
		const blocked = new Set(view === 'servers' ? current.blockedServers : current.blockedDms)

		// A picker can be as long as his server list, so it scrolls: the page
		// itself does not, and a row past the screen would be unreachable.
		return (
			<Page>
				<ScrollView contentContainerStyle={styles.page}>
					<Stack spacing={24}>
						<TableRowGroup>
							<TableRow
								icon={backIcon ? <TableRowAssetIcon name={backIcon} /> : undefined}
								label="Back"
								onPress={() => setView('main')}
							/>
						</TableRowGroup>

						<TableRowGroup>
							{list.map(item => (
								<TableSwitchRow
									key={item.id}
									label={item.name}
									value={blocked.has(item.id)}
									onValueChange={value =>
										view === 'servers'
											? blockServer(item.id, value)
											: blockDm(item.id, value)
									}
								/>
							))}
						</TableRowGroup>
					</Stack>
				</ScrollView>
			</Page>
		)
	}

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
						label={counted('Blocked servers', current.blockedServers.length)}
						onPress={() => setView('servers')}
					/>
					<TableRow
						label={counted('Blocked DMs', current.blockedDms.length)}
						onPress={() => setView('dms')}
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

const styles = StyleSheet.create({
	page: {
		paddingBottom: 40,
	},
})
