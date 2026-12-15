/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Stores } from '@valenced/discord/flux'
import { Design } from '@valenced/discord/design'
import { copyLog, log } from './log'
import { markSeen } from './receipts'
import { bind, update, useSettings } from './store'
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

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="EyeIcon" />}
						label="Show Sent and Seen"
						subLabel="A line under your own DM messages: Sent, then Seen once the other phone says it was read."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="TextIcon" />}
						label="Show the time"
						subLabel="Adds the moment it was read after the word Seen."
						value={Boolean(settings.showTime)}
						onValueChange={value => update({ showTime: value })}
					/>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ChatIcon" />}
						label="Every message"
						subLabel="A line under each of your messages, not only the newest one."
						value={Boolean(settings.everyMessage)}
						onValueChange={value => update({ everyMessage: value })}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="ReactionIcon" />}
						label="Tell the other side"
						subLabel="When you read someone's DM, their phone is told, so they see Seen under their message. Turn it off and their receipts stop arriving here too."
						value={Boolean(settings.reportReads)}
						onValueChange={value => update({ reportReads: value })}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="SparklesIcon" />}
						label="Mark the last message Seen"
						subLabel="Draws the line on the newest message of yours in this chat, so the look can be checked."
						onPress={markLastSeen}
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

/** Draws Seen on the newest message of yours in the chat that is open. */
function markLastSeen(): void {
	const stores = Stores as unknown as Record<string, any>
	try {
		const channelId = stores?.SelectedChannelStore?.getChannelId?.()
		if (!channelId) {
			log('test: no chat is open')
			return
		}
		const me = stores?.UserStore?.getCurrentUser?.()?.id
		const list = stores?.MessageStore?.getMessages?.(channelId)
		const array = Array.isArray(list?._array)
			? list._array
			: typeof list?.toArray === 'function'
				? list.toArray()
				: []
		let id: string | undefined
		for (let index = array.length - 1; index >= 0; index--) {
			const message = array[index]
			const author = message?.authorId ?? message?.author?.id
			if (author === me && message?.id) {
				id = message.id
				break
			}
		}
		if (!id) {
			log('test: no message of yours in this chat')
			return
		}
		markSeen(id, Date.now())
		stores?.MessageStore?.emitChange?.()
		log(`test: marked ${id} seen`)
	} catch (error) {
		log(`test failed: ${String(error)}`)
	}
}
