/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Custom Profile: your own name, avatar, banner, bio, colours and pronouns,
 * drawn over the signed-in account. The profile is saved on the phone, and
 * nothing is sent anywhere.
 */
import { log } from './log'
import { installProbe } from './probe'
import { installRenderPatches, seedBadgeLibrary } from './render'
import SettingsScreen from './settings'
import { bind, DEFAULTS, type Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Custom Profile 1.0.6 started')
		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		installRenderPatches(cleanup)
		installProbe(cleanup)
		// Discord has enough to do right after it starts.
		setTimeout(() => seedBadgeLibrary(), 5000)
	},
	SettingsComponent: SettingsScreen,
})
