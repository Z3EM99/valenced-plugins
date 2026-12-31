/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The automatic check. It runs a few seconds after the app starts, draws nothing, and when
 * updates are waiting it says so through the app's own toast. It reads nothing from the app's
 * settings config and adds nothing to any registry: the plugin's own page and the toast are the
 * only two surfaces it touches.
 */
import { check } from './flow'
import { log, noteError, toast } from './log'

/** How long after start the check runs, so it does not compete with the app's own startup. */
export const AUTO_CHECK_DELAY_MS = 4000
/** How long the first toast is left alone before the second one follows it. */
const SECOND_TOAST_MS = 3500

/** Runs the same check the page runs, then says what is waiting. Never throws. */
export async function autoCheck(): Promise<void> {
	try {
		log('auto: checking for updates in the background')
		const waiting = await check(false)
		log(`auto: ${waiting} update(s) waiting`)
		if (waiting > 0) {
			toast(`${waiting} plugin update${waiting === 1 ? '' : 's'} available`)
			// The toast API here carries text only, so the second line is a second toast.
			setTimeout(() => toast('Open Plugin Manager to update'), SECOND_TOAST_MS)
		}
	} catch (error) {
		noteError('auto: the automatic check', error)
	}
}
