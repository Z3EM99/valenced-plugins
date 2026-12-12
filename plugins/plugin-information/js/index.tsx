import { api } from './api'
import { installSettingsRow } from './row'
import { DefaultSettings, type Settings } from './settings'
import SettingsScreen from './settingsScreen'
import { initStore } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { default: DefaultSettings, load: true },

	start({ cleanup, jsonStorage, logger, pluginSettings }) {
		api.pluginSettings = pluginSettings

		const store = jsonStorage as unknown as {
			cache?: Settings
			set: (value: Settings, replace?: boolean) => unknown
		}

		const get = (): Settings => ({ ...DefaultSettings, ...(store.cache ?? {}) })

		const set = (next: Settings) => {
			try {
				void store.set({ ...next }, true)
			} catch (error) {
				logger.log(`Plugins Information: could not save: ${String(error)}`)
			}
		}

		initStore(get, set)
		cleanup(installSettingsRow())

		logger.log('Plugins Information started')
	},

	SettingsComponent() {
		return <SettingsScreen />
	},
})
