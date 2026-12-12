import { DefaultSettings, type Settings } from './layout'
import { installSettingsLayout } from './patch'
import SettingsScreen from './settings'
import { notify } from './state'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, jsonStorage, logger }) {
		const store = jsonStorage as unknown as {
			cache?: Settings
			set: (value: Settings, replace?: boolean) => unknown
		}

		const get = (): Settings => ({ ...DefaultSettings, ...(store.cache ?? {}) })

		const set = (next: Settings) => {
			try {
				void store.set({ ...next }, true)
			} catch (error) {
				logger.log(`Settings Layout: could not save the layout: ${String(error)}`)
			}
			notify()
		}

		installSettingsLayout({
			cleanup,
			get,
			set,
			log: message => logger.log(`Settings Layout: ${message}`),
		})

		logger.log('Settings Layout started')
	},

	SettingsComponent({ api }) {
		return <SettingsScreen api={api} />
	},
})
