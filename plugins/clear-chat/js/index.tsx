import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { patchMessages } from './hide'
import { injectRows, watchOpeners } from './sheets'
import { bind, restoreAll } from './storage'
import { confirmClear, openSelect } from './ui'

interface Settings {
	channels: Record<string, { clearedAt?: number; hidden?: string[] }>
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: { channels: {} } },

	start({ cleanup, jsonStorage, logger }) {
		const log = (message: string) => logger.log(message)

		bind(jsonStorage)
		patchMessages(cleanup, log)
		watchOpeners(cleanup, log)
		injectRows(cleanup, log, {
			onClear: channelId => confirmClear(channelId, log),
			onSelect: (channelId, messageId) => openSelect(channelId, messageId, log),
		})

		logger.log('Clear Chat started')
	},

	SettingsComponent({ api }) {
		const { TableRowGroup, TableRow } = Design
		const settings = api.jsonStorage.use()
		const quiet = (_message: string) => {}

		const currentChannel = () => {
			try {
				return String(
					(Stores as any).SelectedChannelStore?.getCurrentlySelectedChannelId?.() ?? '',
				)
			} catch {
				return ''
			}
		}

		const hidden = Object.keys(settings?.channels ?? {}).length

		return (
			<TableRowGroup title="Clear Chat">
				<TableRow
					label="Clear the chat I am viewing"
					subLabel="Hides this conversation on this phone only"
					onPress={() => confirmClear(currentChannel(), quiet)}
				/>
				<TableRow
					label="Select messages to hide"
					subLabel="Pick several messages and hide them for you"
					onPress={() => openSelect(currentChannel(), '', quiet)}
				/>
				<TableRow
					label="Show everything again"
					subLabel={hidden ? `${hidden} chat(s) hidden` : 'Nothing is hidden'}
					onPress={() => restoreAll()}
				/>
			</TableRowGroup>
		)
	},
})
