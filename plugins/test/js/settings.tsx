/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The two colour switches are independent, and the only state they refuse is
 * both off: switching off the one that is on while the other is already off
 * turns the other one on instead.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { iconName } from './icons'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const { Stack, TableRow, TableRowGroup, TableSwitchRow, Text } = Design

const bubbleIcon = iconName([
	'ChatBubbleIcon',
	'MessageIcon',
	'ChatIcon',
	'BubbleIcon',
])
const textIcon = iconName(['TextIcon', 'PencilIcon', 'FontIcon'])

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const { bubble, text } = useSettings()

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={
							bubbleIcon ? <TableRowAssetIcon name={bubbleIcon} /> : undefined
						}
						label="Colour the bubble"
						subLabel="The role colour fills the bubble behind the words."
						value={bubble}
						onValueChange={value => {
							if (value) update({ bubble: true })
							else update(text ? { bubble: false } : { bubble: false, text: true })
						}}
					/>
					<TableSwitchRow
						icon={textIcon ? <TableRowAssetIcon name={textIcon} /> : undefined}
						label="Colour the text"
						subLabel="The role colour goes on the words themselves."
						value={text}
						onValueChange={value => {
							if (value) update({ text: true })
							else update(bubble ? { text: false } : { text: false, bubble: true })
						}}
					/>
				</TableRowGroup>

				<Text variant="text-sm/medium" color="text-muted">
					Open a server chat, then Copy log here to see which route ran.
				</Text>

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
