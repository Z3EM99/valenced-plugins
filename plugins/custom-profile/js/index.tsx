/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Custom Profile: your own name, avatar, banner, bio, colours and pronouns,
 * drawn over the signed-in account. The profile is saved on the phone, and
 * nothing is sent anywhere.
 *
 * start does nothing that can take time. Valenced starts every plugin in one
 * pass, one after another, and only reports the app as started once that pass
 * is done, so a plugin that reads a store, touches the disk or walks a list
 * here is a plugin that can hold the whole app at its startup screen. This one
 * keeps a reference to its storage document, schedules two small things for
 * after the pass, and returns.
 */
import { bindPorted, projectToProfile, unbindPorted } from './bridge'
import { log, noteError } from './log'
import { installRenderPatches } from './render'
import SettingsScreen from './settings'
import { DEFAULTS, ensureBound, keepStorage, releaseStorage, type Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		try {
			keepStorage(jsonStorage)
			// A reference, not a read: the drawing side was only ever bound when the settings screen was opened, so
			// until then it answered every lookup with an empty profile
			ensureBound()
			bindPorted(jsonStorage)
			cleanup(() => {
				// Only this start's own document is let go: a reload starts the plugin again with a new one, and the
				// old instance's cleanup used to clear the new binding, which left every read empty
				releaseStorage(jsonStorage)
				unbindPorted(jsonStorage)
			})
		} catch (error) {
			noteError('start: storage', error)
		}

		setTimeout(() => {
			try {
				installRenderPatches(cleanup)
			} catch (error) {
				noteError('start: render patches', error)
			}
			try {
				// Whatever the editor saved before this start, drawn again now
				projectToProfile()
			} catch (error) {
				noteError('start: project', error)
			}
		}, 1000)

		log('Custom Profile 1.0.39 started')
	},
	SettingsComponent: SettingsScreen,
})
