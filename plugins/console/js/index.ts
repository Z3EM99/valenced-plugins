/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Console: the F12 experience on the phone. Console output, errors, Discord's
 * event feed, the requests that pass through JavaScript, the component under a
 * tap, and a command box that runs in the app's own context.
 *
 * Nothing is read from the client while this file is evaluated: every module
 * lookup happens inside a function and inside a try, and start never throws.
 * A plugin that throws while it loads is disabled and saved off by the client,
 * so a console that breaks on a build it has never seen would be worse than no
 * console at all.
 */

import { startCapture } from './capture'
import { log, noteError } from './log'
import ConsoleScreen from './page'
import { installRow, setRowVisible } from './row'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings, subscribeSettings } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},

	start({ cleanup, jsonStorage, plugin }) {
		try {
			bind(jsonStorage)
			log('Console 1.0.0 started')

			startCapture(cleanup)
			installRow(cleanup, () => settings().row)

			try {
				cleanup(
					subscribeSettings(() => {
						try {
							setRowVisible(settings().row)
						} catch (error) {
							noteError('row switch', error)
						}
					}),
				)
			} catch (error) {
				noteError('settings subscription', error)
			}

			try {
				setRowVisible(settings().row)
			} catch (error) {
				noteError('row', error)
			}

			// Turning it on from the plugin's own page happens after the app has
			// drawn itself; the row is registered either way, so a reload is only
			// the honest answer when the plugin was started late.
			if (plugin?.startedLate) {
				try {
					plugin.requireReload?.()
				} catch {}
			}
		} catch (error) {
			noteError('start', error)
		}
	},

	SettingsComponent,
})

export { ConsoleScreen }
