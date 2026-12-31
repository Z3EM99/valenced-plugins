/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Manager: an update check that runs by itself a few seconds after the app starts and
 * says so through the app's own toast, and the rest of the plugin work done where you are,
 * without a reload for anything that can be done without one.
 *
 * The button over the Plugins page comes from a copy of that page's settings entry, registered
 * into the plugin registry under the same key; the app's own entry is never touched, nothing is
 * initialized early, and the settings UI is never refreshed by force.
 */
import { AUTO_CHECK_DELAY_MS, autoCheck } from './auto'
import { addEntry } from './entry'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		// Nothing in start may throw: a plugin that throws here is written off by the app.
		try {
			log('start: the plugin is starting')
			bind(jsonStorage)
			log('start: the settings storage is bound')
			log('Plugin Manager 1.0.18 started')

			cleanup(() => bind(null))
			log('start: the storage cleanup is registered')

			// Turning it on from the settings screen happens after the list is drawn.
			if (plugin?.startedLate) {
				log('start: the plugin started after the app, asking for the reload it needs')
				plugin.requireReload?.()
			} else {
				log('start: the plugin started with the app, no reload needed')
			}

			log('start: registering the pill over the Plugins page')
			addEntry(cleanup)
			log('start: the pill step is done')

			if (settings().autoCheck) {
				// Nothing on screen while it works; the toast is the only thing it draws.
				const timer = setTimeout(() => void autoCheck(), AUTO_CHECK_DELAY_MS)
				cleanup(() => clearTimeout(timer))
				log(`start: the automatic check is on, running ${AUTO_CHECK_DELAY_MS}ms after start`)
			} else {
				log('start: the automatic check is off, the Check now row is the only way to check')
			}
		} catch (error) {
			noteError('start', error)
		}
	},
	SettingsComponent,
})
