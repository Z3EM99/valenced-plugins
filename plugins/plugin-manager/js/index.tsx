/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Manager: a check for updates at the top of the plugins list, and the
 * rest of the plugin work done where you are, without a reload for anything
 * that can be done without one.
 */
import { check } from './flow'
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
			log('Plugin Manager 1.0.12 started')

			cleanup(() => bind(null))
			log('start: the storage cleanup is registered')

			// Turning it on from the settings screen happens after the list is drawn.
			if (plugin?.startedLate) {
				log('start: the plugin started after the app, asking for the reload it needs')
				plugin.requireReload?.()
			} else {
				log('start: the plugin started with the app, no reload needed')
			}

			log('start: looking at where the settings config lives, changing nothing')
			addEntry(cleanup)
			log('start: the probe step is done')

			if (settings().checkOnOpen) {
				log('start: check on open is on, checking in a moment')
				setTimeout(() => void check(false), 1500)
			} else {
				log('start: check on open is off, nothing to do until the pill is pressed')
			}
		} catch (error) {
			noteError('start', error)
		}
	},
	SettingsComponent,
})
