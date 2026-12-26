/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Undo Send: a chip after a message leaves, for as long as he set, and the
 * message gone again if he taps it. The send watch arms it and the message bar
 * draws it; the settings page says what Undo can and cannot do.
 */
import { log } from './log'
import { installChip } from './mount'
import { installSendWatch } from './send'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		bind(jsonStorage)
		log('Undo Send 1.0.0 started')

		cleanup(() => bind(null))

		// The watch goes in first, so the actions module is held before the chip
		// can need it. Both are patches on modules that are already loaded by the
		// time the plugin starts, so nothing here waits on a reload.
		installSendWatch(cleanup)
		installChip(cleanup)
	},
	SettingsComponent,
})
