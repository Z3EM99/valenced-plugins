/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Manager: an update check that runs by itself a few seconds after the app starts and
 * says so through the app's own toast, and the rest of the plugin work done where you are,
 * without a reload for anything that can be done without one.
 *
 * The button is one row of our own at the very top of the Settings page, in a section of our own
 * with index 0, which the client unshifts above every section it adds itself. Nothing the app
 * registered is read, copied, patched or wrapped.
 */
import { AUTO_CHECK_DELAY_MS, autoCheck } from './auto'
import { addRow } from './register'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

type Any = Record<string, any>

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start(api) {
		// Nothing in start may throw: a plugin that throws here is written off by the app.
		try {
			const { cleanup, jsonStorage, plugin } = (api ?? {}) as Any
			log('start: the plugin is starting')
			bind(jsonStorage)
			log('start: the settings storage is bound')
			log('Plugin Manager 1.0.21 started')

			cleanup(() => bind(null))
			log('start: the storage cleanup is registered')

			// Turning it on from the settings screen happens after the list is drawn.
			if (plugin?.startedLate) {
				log('start: the plugin started after the app, asking for the reload it needs')
				plugin.requireReload?.()
			} else {
				log('start: the plugin started with the app, no reload needed')
			}

			log('start: adding the Check for updates row to Settings')
			addRow(cleanup)
			log('start: the row step is done')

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
