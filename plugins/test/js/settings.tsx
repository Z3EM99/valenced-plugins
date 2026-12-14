/*
 * Part of Test, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The paired-switch behaviour - the switch that is the only one on stays
 * locked, and the other one takes over when it is switched off - is taken from
 * Mute Bubble by coder.gg (https://github.com/il1ll/ValencedPlugins, plugin
 * mutebubble, GPL-3.0-or-later). Changed here for two colour targets.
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
const outsideIcon = iconName(['ArrowUpIcon', 'ExitIcon', 'LinkIcon'])

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const { bubble, text, outside } = useSettings()

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={
							bubbleIcon ? <TableRowAssetIcon name={bubbleIcon} /> : undefined
						}
						label="Colour the bubble"
						subLabel={
							bubble && !text
								? 'Turn on the text colour to hide this one'
								: 'The role colour fills the bubble behind the words.'
						}
						value={bubble}
						disabled={bubble && !text}
						onValueChange={value => {
							if (!value && !text) return
							update(value ? { bubble: true } : { bubble: false, text: true })
						}}
					/>
					<TableSwitchRow
						icon={textIcon ? <TableRowAssetIcon name={textIcon} /> : undefined}
						label="Colour the text"
						subLabel={
							text && !bubble
								? 'Turn on the bubble colour to hide this one'
								: 'The role colour goes on the words themselves.'
						}
						value={text}
						disabled={text && !bubble}
						onValueChange={value => {
							if (!value && !bubble) return
							update({ text: value })
						}}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableSwitchRow
						icon={
							outsideIcon ? <TableRowAssetIcon name={outsideIcon} /> : undefined
						}
						label="Text outside the bubble"
						subLabel="Moves the words into their own card, drawn apart from the bubble's text."
						value={outside}
						onValueChange={value => update({ outside: value })}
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
