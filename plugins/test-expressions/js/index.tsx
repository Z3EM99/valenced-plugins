/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * Test: a server emoji or sticker that arrives as a link is drawn as the emoji
 * or the sticker, and one the account cannot send goes out as that same link.
 * The display half is the one worth copying into a real plugin.
 */

import SettingsComponent from './settings'
import { log } from './log'
import { attachDisplay } from './display'
import { attachSend } from './send'
import { bind, DEFAULTS, flushStorage } from './store'
import type { Settings } from './store'

declare const plugin: any
declare const __TEST_VERSION__: string

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }: any) {
		bind(jsonStorage)
		log(`Test ${__TEST_VERSION__} started`)

		cleanup(() => {
			flushStorage()
			bind(null)
		})

		attachDisplay(cleanup)
		attachSend(cleanup)
	},
	SettingsComponent,
})
