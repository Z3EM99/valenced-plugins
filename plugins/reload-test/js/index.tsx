/*
 * Part of Reload Test, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Proves the reload requirement: the plugin asks for a reload when it starts, when it is
 * turned off, and when its own settings page is opened. Nothing here reads the app while the
 * script is being evaluated, and nothing in start can throw.
 */
import { log, noteError } from './log'
import { askReload } from './reload'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ jsonStorage }) {
		try {
			bind(jsonStorage)
			log('start: the plugin started')
			setTimeout(
				() => askReload('Reload required: the plugin was just started'),
				1500,
			)
		} catch (error) {
			noteError('start', error)
		}
	},
	stop() {
		try {
			log('stop: the plugin was turned off')
			askReload('Reload required: the plugin was turned off')
		} catch (error) {
			noteError('stop', error)
		}
	},
	SettingsComponent,
})
