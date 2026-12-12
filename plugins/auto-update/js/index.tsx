import { installSettingsRow } from './row'
import { DefaultSettings, type Settings } from './settings'
import SettingsScreen from './screen'
import { initStore, reportStorageError, setStartError } from './store'
import { startUpdater } from './updater'

/**
 * Nothing here may throw. Valenced reports any error thrown by `start` as a
 * failed start and disables the plugin, so the whole body is guarded and the
 * two things that touch the app are started after start has returned.
 */
export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { default: DefaultSettings, load: false },

	start({ cleanup, jsonStorage, logger }) {
		let active = true
		cleanup(() => {
			active = false
		})

		try {
			let writeQueue = Promise.resolve()
			initStore(jsonStorage.get(), next => {
				writeQueue = writeQueue
					.then(async () => {
						await jsonStorage.set(next, true)
						const verified = await jsonStorage.get()
						if (JSON.stringify(verified) !== JSON.stringify(next)) {
							throw new Error('settings read-back did not match')
						}
					})
					.catch(error => {
						try {
							logger?.log(`Auto Update: could not save: ${String(error)}`)
						} catch {}
						if (active) reportStorageError('Could not save settings.')
					})
			})
		} catch (error) {
			setStartError(`settings: ${String(error)}`)
			reportStorageError('Could not read the settings.')
		}

		// The settings row and the update loop both touch the app's own modules,
		// which are not all up this early. Starting them from a timer keeps any
		// failure out of the start lifecycle, where it would disable the plugin.
		const timer = setTimeout(() => {
			if (!active) return
			try {
				cleanup(installSettingsRow())
			} catch (error) {
				setStartError(`settings row: ${String(error)}`)
			}
			try {
				cleanup(startUpdater())
			} catch (error) {
				setStartError(`updater: ${String(error)}`)
			}
		}, 0)

		cleanup(() => clearTimeout(timer))
	},

	SettingsComponent() {
		return <SettingsScreen />
	},
})
