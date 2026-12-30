/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * VR Status: the Meta Quest headset badge, from a second session that is made
 * over HTTPS with its own OAuth token.
 *
 * What it does not do is the point. It does not patch the gateway, does not
 * replace the identify frame, does not re-identify and never asks for a reload.
 * Every one of those is what the versions up to 1.0.8 did, and every one of
 * them ended in a reload prompt or a login loop.
 */
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { resume, resumeFromClipboard, stopForGood } from './session'
import { appState } from './runtime'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

declare const plugin: any
declare const __VR_STATUS_VERSION__: string

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }: any) {
		// Nothing in here may throw: the client disables a plugin that does, and
		// a start that fails at boot is a plugin that looks broken until it is
		// turned on by hand.
		try {
			begin(jsonStorage, cleanup)
		} catch (error) {
			noteError('start', error)
		}
	},
	SettingsComponent,
})

function begin(jsonStorage: any, cleanup: (fn: () => void) => void): void {
	{
		bind(jsonStorage)
		log(`VR Status ${__VR_STATUS_VERSION__} started`)

		const storage: any = jsonStorage
		const start = () => {
			const saved = settings()
			log(
				`storage: ${storage?.loaded ? 'loaded' : 'not loaded'}, ` +
					`${saved.accessToken ? 'a login is stored' : 'no login stored'}`,
			)
			resume()
		}
		if (storage && storage.loaded === false && typeof storage.get === 'function') {
			Promise.resolve(storage.get())
				.then(start)
				.catch((error: unknown) => {
					log(`storage: could not be read, ${String(error)}`)
					start()
				})
		} else {
			start()
		}

		// The browser cannot hand the redirect back, so when he returns to the app
		// the clipboard is checked for it. Nothing else is ever read from it.
		let subscription: any = null
		try {
			subscription = appState()?.addEventListener?.('change', (state: string) => {
				if (state === 'active') void resumeFromClipboard()
			})
		} catch (error) {
			noteError('clipboard watch', error)
		}

		cleanup(() => {
			try {
				subscription?.remove?.()
			} catch {
				// Already gone.
			}
			stopForGood()
			bind(null)
		})
	}
}
