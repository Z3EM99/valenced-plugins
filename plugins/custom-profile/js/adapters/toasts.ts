/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { log } from '../log'

export function showToast(text: string, _icon?: number): void {
	try {
		ToastActionCreators.open('com.z3em99.custom-profile.toast', { text })
	} catch {
		log(`toast: ${text}`)
	}
}
