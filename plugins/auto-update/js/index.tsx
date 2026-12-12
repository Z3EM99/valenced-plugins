import { installSettingsRow } from './row'
import { DefaultSettings, type Settings } from './settings'
import SettingsScreen from './screen'
import { initStore, reportStorageError } from './store'
import { startUpdater } from './updater'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { default: DefaultSettings, load: false },

	start({ cleanup, jsonStorage, logger }) {
		let active = true
		cleanup(() => {
			active = false
		})

		let writeQueue = Promise.resolve()
		const loaded = jsonStorage.get()
		initStore(loaded, next => {
			writeQueue = writeQueue
				.then(async () => {
					await jsonStorage.set(next, true)
					const verified = await jsonStorage.get()
					if (JSON.stringify(verified) !== JSON.stringify(next)) {
						throw new Error('settings read-back did not match')
					}
				})
				.catch(error => {
					logger.log(`Auto Update: could not save: ${String(error)}`)
					if (active) reportStorageError('Could not save settings.')
				})
		})

		cleanup(installSettingsRow())
		cleanup(startUpdater())
	},

	SettingsComponent() {
		return <SettingsScreen />
	},
})
