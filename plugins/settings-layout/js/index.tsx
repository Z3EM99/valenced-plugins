import { DefaultSettings, dropLockedHidden, type Settings } from './layout'
import { installBlocklist, syncBlocklist } from './blocklist'
import { installSettingsLayout, lastSeen, refreshSnapshot } from './patch'
import { setStore } from './write'
import { installSettingsRow } from './row'
import SettingsScreen from './settings'
import {
	liveSettings,
	notify,
	setErrorSink,
	setLiveSettings,
} from './state'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, jsonStorage, logger }) {
		const store = jsonStorage as unknown as {
			cache?: Settings
			set: (value: Settings, replace?: boolean) => unknown
		}

		const get = (): Settings =>
			liveSettings(() => ({ ...DefaultSettings, ...(store.cache ?? {}) }))

		setStore(store)
		setLiveSettings(get())

		const set = (next: Settings) => {
			setLiveSettings(next)
			refreshSnapshot(next)
			syncBlocklist(next, lastSeen.sections)
			try {
				void store.set({ ...next }, true)
			} catch (error) {
				logger.log(`Settings Layout: could not save the layout: ${String(error)}`)
			}
			notify()
		}

		// Kept so the plugin page can copy the last error in one tap. Written
		// without notifying: this runs while something else is already failing.
		setErrorSink(text => {
			try {
				void store.set(
					{
						...get(),
						lastError: text.slice(0, 8000),
						lastErrorAt: new Date().toISOString(),
					},
					true,
				)
			} catch {}
		})

		// A build that hid rows in Valenced's own group left them behind. Put
		// that group back whole before anything else reads the layout.
		const cleaned = dropLockedHidden(get())
		if (cleaned) set(cleaned)

		installSettingsLayout({
			cleanup,
			get,
			set,
			log: message => logger.log(`Settings Layout: ${message}`),
		})

		cleanup(installSettingsRow())
		installBlocklist({ cleanup, get })
		refreshSnapshot(get())
		syncBlocklist(get(), lastSeen.sections)

		logger.log('Settings Layout started')
	},

	SettingsComponent({ api }) {
		return <SettingsScreen api={api} />
	},
})
