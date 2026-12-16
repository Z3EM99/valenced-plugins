/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { log } from './log'
import { installRowWrapper, patchProfileMenu, probe } from './menu'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Profile Actions 1.0.7 started')

		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		probe()
		installRowWrapper(cleanup)
		patchProfileMenu(cleanup)
	},
	SettingsComponent,
})
