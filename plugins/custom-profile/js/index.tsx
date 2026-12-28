/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Custom Profile: your own name, avatar, banner, bio, colours and pronouns,
 * drawn over the signed-in account. The profile is saved on the phone, and
 * nothing is sent anywhere.
 *
 * Every part of the start runs on its own: one part that throws is logged and
 * left out, and the rest of the plugin, and the app around it, keeps going.
 */
// The guards come first: they must run before any other file of this plugin.
import './safety'
import { bindPorted } from './bridge'
import { log, noteError } from './log'
import { installProbe } from './probe'
import { installRenderPatches } from './render'
import SettingsScreen from './settings'
import { bind, DEFAULTS, type Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		const part = (name: string, run: () => void) => {
			try {
				run()
			} catch (error) {
				noteError(`start: ${name}`, error)
			}
		}

		part('storage', () => {
			bind(jsonStorage)
			cleanup(() => bind(null))
		})
		part('editor store', () => {
			bindPorted(jsonStorage)
			cleanup(() => bindPorted(null))
		})
		part('reload', () => {
			if (plugin?.startedLate) plugin.requireReload?.()
		})
		part('render patches', () => installRenderPatches(cleanup))
		part('probe', () => installProbe(cleanup))
		log('Custom Profile 1.0.10 started')
	},
	SettingsComponent: SettingsScreen,
})
