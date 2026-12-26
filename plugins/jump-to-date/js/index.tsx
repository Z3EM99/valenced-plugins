/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Jump to Date: a calendar in any chat, and the first message of the day it
 * picks. The header carries the way in; the sheet does the looking and the
 * landing.
 */
import { patchHeader } from './header'
import { log } from './log'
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
		log('Jump to Date 1.0.0 started')

		cleanup(() => bind(null))

		// Turning it on from the settings screen happens after the app has drawn
		// itself, and the header is already mounted: a reload is the honest fix.
		if (plugin?.startedLate) plugin.requireReload?.()

		patchHeader(cleanup)
	},
	SettingsComponent,
})
