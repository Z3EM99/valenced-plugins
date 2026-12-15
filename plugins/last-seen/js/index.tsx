/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { log } from './log'
import { startTracking } from './presence'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import { patchSurfaces } from './surfaces'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Last Seen 1.0.0 started')

		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		startTracking(cleanup)
		patchSurfaces(cleanup)

		log('Last Seen is drawing')
	},
	SettingsComponent,
})
