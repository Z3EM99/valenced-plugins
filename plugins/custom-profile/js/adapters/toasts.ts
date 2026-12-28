/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Toasts come from the app's own action creators, and that part of the API
 * refuses to be touched before the app's index module is up: importing it at
 * the top of the file reads it while the plugin script is being evaluated,
 * which is too early, and the whole plugin then fails to load. So it is read
 * here instead, when a toast is actually shown.
 */
import { log } from '../log'

declare const valenced: any

function toastActions(): any {
	try {
		const runtime = typeof valenced !== 'undefined' ? valenced : undefined
		return runtime?.discord?.actions?.ToastActionCreators
	} catch {
		return undefined
	}
}

export function showToast(text: string, _icon?: number): void {
	try {
		const actions = toastActions()
		if (actions?.open) actions.open('com.z3em99.custom-profile.toast', { text })
		else log(`toast: ${text}`)
	} catch {
		log(`toast: ${text}`)
	}
}
