/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Undo Send: a message is held on its way out for as long as he set, and only
 * leaves when that window runs out. Undo takes it back before it ever goes, and
 * the text returns to the composer.
 */
import { installComposer } from './composer'
import { log } from './log'
import { installActionsToggle, installChip, installHeaderToggle } from './mount'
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
		log('Undo Send 1.0.8 started')

		cleanup(() => bind(null))

		// The composer handle is read first, so an Undo can put the text back the
		// moment the watch catches a send. All three are patches on modules that
		// are already loaded when the plugin starts, so nothing waits on a reload.
		installComposer(cleanup)
		installSendWatch(cleanup)
		installChip(cleanup)
		installHeaderToggle(cleanup)
		installActionsToggle(cleanup)
	},
	SettingsComponent,
})
