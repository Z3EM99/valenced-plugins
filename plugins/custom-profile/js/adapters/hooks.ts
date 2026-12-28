/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { noteError } from '../log'
import { showToast } from './toasts'

export function toastError(error: unknown): void {
	const message = error instanceof Error ? error.message : String(error)
	noteError('ported screen', error)
	showToast(message)
}
