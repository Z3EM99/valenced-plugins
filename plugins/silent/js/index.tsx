/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { installSilentCall } from './features/call'
import { installSilentEdit } from './features/edit'
import { installSilentLeave } from './features/leave'
import { installSilentMentions } from './features/mentions'
import { installSilentMessages } from './features/messages'
import { installSilentTyping } from './features/typing'
import { log } from './log'
import { installQuickButton } from './quick'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

const on = (key: keyof Settings) => () => settings()[key]

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		bind(jsonStorage)
		log('Silent started')

		cleanup(() => bind(null))
		installSilentEdit(cleanup, on('edit'))
		installSilentLeave(cleanup, on('leave'))
		installSilentTyping(cleanup, on('typing'))
		installSilentMentions(cleanup, on('mentions'))
		installSilentMessages(cleanup, on('messages'))
		installSilentCall(cleanup, on('call'))
		installQuickButton(cleanup)
	},
	SettingsComponent,
})
