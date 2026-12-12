import { api } from './api'
import { installSettingsRow } from './row'
import { DefaultSettings, type Settings } from './settings'
import SettingsScreen from './settingsScreen'
import { initStore, reportStorageError } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { default: DefaultSettings, load: false },

	start({ cleanup, jsonStorage, logger, pluginSettings }) {
		api.pluginSettings = pluginSettings
		let active = true
		cleanup(() => { active = false })
		let writeQueue = Promise.resolve()
		const loaded = jsonStorage.get()
		initStore(loaded, next => {
			writeQueue = writeQueue.then(async () => {
				await jsonStorage.set(next, true)
				const verified = await jsonStorage.get()
				if (JSON.stringify(verified) !== JSON.stringify(next)) throw new Error('settings read-back did not match')
			}).catch(error => {
				logger.log(`Plugins Information: could not save: ${String(error)}`)
				if (active) reportStorageError('Could not save settings.')
			})
		})
		cleanup(installSettingsRow())
	},

	SettingsComponent() {
		return <SettingsScreen />
	},
})
