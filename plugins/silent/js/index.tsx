/**
 * Silent: six quiet switches and a quick button, in one plugin.
 *
 * Ported from four GPL-3.0 plugins, each credited in the manifest and the
 * repository README:
 *  - Silent Edit: coder.gg (il1ll/ValencedPlugins)
 *  - Silent Leave, Silent Mentions, Silent Messages: Yumistra (Freestyle-Valenced)
 *  - Silent Typing: Palm (Valenced/valenced-community-plugins)
 *  - Silent Call: Palm's Better Calls, ported by MarkLong0467 (EskimoPlugins)
 *
 * Every patch stays installed and asks the switch each time it runs, so a
 * switch takes effect without a reload.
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
