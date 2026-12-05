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
		const log = (message: string) => {
			try {
				logger.log(message)
			} catch {
				/* ignore */
			}
		}

		// Every step stands alone: if one fails, the rest of the plugin still loads
		// and Discord keeps working.
		try {
			bind(jsonStorage)
		} catch (error) {
			log(`storage unavailable: ${String(error)}`)
		}
		try {
			patchMessages(cleanup, log)
		} catch (error) {
			log(`message filter unavailable: ${String(error)}`)
		}
		try {
			watchOpeners(cleanup, log)
		} catch (error) {
			log(`menu watchers unavailable: ${String(error)}`)
		}
		try {
			injectRows(cleanup, log, {
				onClear: channelId => confirmClear(channelId, log),
				onSelect: (channelId, messageId) => openSelect(channelId, messageId, log),
			})
		} catch (error) {
			log(`menu rows unavailable: ${String(error)}`)
		}

		log('Clear Chat started')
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

		let hidden = 0
		try {
			hidden = Object.keys(settings?.channels ?? {}).length
		} catch {
			hidden = 0
		}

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
					onPress={() => {
						try {
							restoreAll()
						} catch {
							/* ignore */
						}
					}}
				/>
			</TableRowGroup>
		)
	},
})
