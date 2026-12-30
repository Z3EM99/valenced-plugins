/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { installSilentCall } from './features/call'
import { installSilentDelete } from './features/delete'
import { installSilentEdit } from './features/edit'
import { installSilentLeave } from './features/leave'
import { installSilentMentions } from './features/mentions'
import { installSilentMessages } from './features/messages'
import { installSilentTyping } from './features/typing'
import { log } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

/** The switch keys, so a feature patch only ever reads a boolean. */
type SwitchKey =
	| 'edit'
	| 'leave'
	| 'typing'
	| 'mentions'
	| 'messages'
	| 'call'
	| 'delete'

const on = (key: SwitchKey) => () => Boolean(settings()[key])

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		bind(jsonStorage)
		log('Silent 1.0.14 started')

		cleanup(() => bind(null))
		installSilentEdit(cleanup, on('edit'))
		installSilentLeave(cleanup, on('leave'))
		installSilentTyping(cleanup, on('typing'))
		installSilentMentions(cleanup, on('mentions'))
		installSilentMessages(cleanup, on('messages'))
		installSilentCall(cleanup, on('call'))
		installSilentDelete(cleanup, on('delete'))
	},
	SettingsComponent,
})
