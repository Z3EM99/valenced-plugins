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
import { log } from './log'
import SettingsComponent from './settings'
import { resume, stopForGood } from './session'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

declare const plugin: any
declare const __VR_STATUS_VERSION__: string

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }: any) {
		bind(jsonStorage)
		log(`VR Status ${__VR_STATUS_VERSION__} started`)

		const storage: any = jsonStorage
		if (storage && storage.loaded === false && typeof storage.get === 'function') {
			Promise.resolve(storage.get())
				.then(() => resume())
				.catch((error: unknown) => log(`storage: ${String(error)}`))
		} else {
			resume()
		}

		cleanup(() => {
			stopForGood()
			bind(null)
		})
	},
	SettingsComponent,
})
