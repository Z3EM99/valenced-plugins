/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Manager: a check for updates at the top of the plugins list, and the
 * rest of the plugin work done where you are, without a reload for anything
 * that can be done without one.
 */
import { check } from './flow'
import { patchHeader } from './header'
import { log } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Plugin Manager 1.0.1 started')

		cleanup(() => bind(null))

		// Turning it on from the settings screen happens after the list is drawn.
		if (plugin?.startedLate) plugin.requireReload?.()

		patchHeader(cleanup)

		if (settings().checkOnOpen) {
			setTimeout(() => void check(false), 1500)
		}
	},
	SettingsComponent,
})
