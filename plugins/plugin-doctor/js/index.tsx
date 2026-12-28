/*
 * Part of Plugin Doctor, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Plugin Doctor: it records why another plugin failed to load or start, and
 * copies that report out. It never changes what the other plugin does, and it
 * does nothing at all until it is started.
 */
import { DEFAULTS, type DoctorState } from './log'
import { bind, installHooks } from './watch'
import DoctorScreen from './screen'

export default plugin<{ jsonStorage: DoctorState }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		try {
			bind(jsonStorage)
			cleanup(() => bind(null))
			installHooks(cleanup)
		} catch {
			// The doctor is never the reason the app does not open.
		}
		try {
			if (plugin?.startedLate) plugin.requireReload?.()
		} catch {
			// Nothing to do.
		}
	},
	SettingsComponent: DoctorScreen,
})
