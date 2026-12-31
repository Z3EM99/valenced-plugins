import SettingsScreen from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'
import { log, noteError } from './log'
import { applyRow } from './row'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { default: DEFAULTS, load: false },

	start({ cleanup, jsonStorage, logger }) {
		try {
			bind(jsonStorage)
			log('started')
			applyRow(settings().enabled)
		} catch (error) {
			noteError('start', error)
			try {
				logger?.log?.(`Discord Extensions: ${String(error)}`)
			} catch {
				// Nothing else to do.
			}
		}
		cleanup(() => {
			try {
				applyRow(false)
			} catch {
				// Nothing to take out.
			}
		})
	},

	SettingsComponent() {
		return <SettingsScreen />
	},
})
