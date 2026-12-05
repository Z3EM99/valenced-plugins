import { Design } from '@valenced/discord/design'
import { startGuard } from './guard'

interface Settings {
	enabled: boolean
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: { enabled: true } },

	start({ cleanup, jsonStorage, logger }) {
		const log = (message: string) => {
			try {
				logger.log(message)
			} catch {
				/* ignore */
			}
		}

		const isOn = () => {
			try {
				return jsonStorage.cache?.enabled ?? true
			} catch {
				return true
			}
		}

		try {
			startGuard(cleanup, log, isOn)
		} catch (error) {
			log(`guard unavailable: ${String(error)}`)
		}

		log('Self Unmute started')
	},

	SettingsComponent({ api }) {
		const { TableRowGroup, TableSwitchRow } = Design
		const settings = api.jsonStorage.use()

		return (
			<TableRowGroup title="Self Unmute">
				<TableSwitchRow
					label="Clear server mute and deafen on me"
					subLabel="Only in servers where you have Mute Members or Deafen Members"
					value={settings?.enabled ?? true}
					onValueChange={value => {
						try {
							api.jsonStorage.set({ enabled: value })
						} catch {
							/* ignore */
						}
					}}
				/>
			</TableRowGroup>
		)
	},
})
