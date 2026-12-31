/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Manager: an update check that runs by itself a few seconds after the app starts and
 * says so through the app's own toast, and the rest of the plugin work done where you are,
 * without a reload for anything that can be done without one.
 *
 * Our page comes from a row of our own in Settings, next to the app's Plugins row, done the way
 * the plugins that already work on this client do it: register a key of our own, add it to the
 * Valenced section, refresh. Nothing the app registered is read, copied, patched or wrapped.
 */
import { AUTO_CHECK_DELAY_MS, autoCheck } from './auto'
import { bindPluginSettings } from './page'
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
			log('Plugin Manager 1.0.20 started')

			cleanup(() => bind(null))
			log('start: the storage cleanup is registered')

			// Turning it on from the settings screen happens after the list is drawn.
			if (plugin?.startedLate) {
				log('start: the plugin started after the app, asking for the reload it needs')
				plugin.requireReload?.()
			} else {
				log('start: the plugin started with the app, no reload needed')
			}

			// The app's plugin settings API: the internal valenced.settings.plugins plugin mounts it
			// on every plugin that declares it as a dependency, through an API decorator.
			const settingsApi =
				(api as Any)?.pluginSettings ?? ((plugin as Any)?.api as Any)?.pluginSettings
			if (settingsApi) {
				bindPluginSettings(settingsApi)
				cleanup(() => bindPluginSettings(null))
				log(
					`start: the plugin settings API came from ${
						(api as Any)?.pluginSettings ? 'the start api' : 'plugin.api'
					}`,
				)
			} else {
				log(
					`start: this build has no plugin settings API; the api exposes: ${Object.keys(
						(api ?? {}) as Any,
					).join(' ')}`,
				)
			}

			log('start: adding the Plugins & Updates row to Settings')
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
