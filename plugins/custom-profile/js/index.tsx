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
import { bindPorted, projectToProfile } from './bridge'
import { syncFromStorage } from './ported/store'
import { keepVersion, log, noteError, pluginVersion, sayVersionWhenKnown, watchVersion } from './log'
import { installRenderPatches, redraw } from './render'
import SettingsScreen from './settings'
import { DEFAULTS, ensureBound, keepStorage, type Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start(api) {
		// The loader reports this plugin's own manifest on the lifecycle's api, which is where the version lives
		keepVersion(api)
		const { cleanup, jsonStorage } = api
		try {
			keepStorage(jsonStorage)
			// A reference, not a read: the drawing side was only ever bound when the settings screen was opened, so
			// until then it answered every lookup with an empty profile
			ensureBound()
			bindPorted(jsonStorage)
			// Read the document here, before any screen can ask for it, and draw from what it says. This is the order
			// the plugin that keeps its state across restarts on this client uses: get() first, then draw, and a
			// redraw on every change it reports.
			let lastSeen = ''
			const seen = () => {
				try {
					return JSON.stringify((jsonStorage as any)?.cache?.ported ?? null)
				} catch {
					return ''
				}
			}
			Promise.resolve((jsonStorage as any)?.get?.())
				.then(() => {
					syncFromStorage()
					projectToProfile()
					redraw()
					lastSeen = seen()
					log('storage: read, drawn from it')
				})
				.catch(error => noteError('start: read storage', error))
			try {
				(jsonStorage as any)?.subscribe?.(() => {
					const now = seen()
					if (now === lastSeen) return
					lastSeen = now
					syncFromStorage()
					redraw()
				})
			} catch (error) {
				noteError('start: subscribe', error)
			}
			// The document is not let go when the plugin stops: a reload starts the plugin again with a new one, and a
			// cleanup that cleared the binding left every read and every write going nowhere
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

		log(`Custom Profile ${pluginVersion()} started`)
		// The loader may not have the manifest yet: the version is said again as soon as it can be read
		sayVersionWhenKnown()
		watchVersion()
	},
	SettingsComponent: SettingsScreen,
})
