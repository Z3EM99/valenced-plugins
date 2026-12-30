/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Role Probe.
 *
 * One job: write what this client keeps on a role into the log, so the answer comes
 * from the client itself and not from what Discord's API is documented to send. It
 * patches nothing, draws nothing on a message and stores nothing.
 */

import SettingsComponent from './settings'
import { log } from './log'
import { logJarStatus } from './native'
import { clearStops } from './stops'
import { watchRows } from './rows'

declare const plugin: any
declare const __ROLE_PROBE_VERSION__: string

const VERSION = typeof __ROLE_PROBE_VERSION__ === 'string' ? __ROLE_PROBE_VERSION__ : ''

/** How long after start the jar's status is read a second time. */
const STATUS_AGAIN_MS = 30_000

export default plugin({
	start({ cleanup }: { cleanup: (fn: () => void) => void }) {
		log(`Role Probe ${VERSION} started`.replace(/\s+/g, ' ').trim())

		// Twice, so the log shows whether the native half answers at start and whether
		// it is still there half a minute later: one line is a start, two are a stage.
		logJarStatus('at start')
		const again = setTimeout(() => logJarStatus('after 30s'), STATUS_AGAIN_MS)

		// Every message row the chat list draws goes into the jar's map: the message id,
		// its author, and the colours the row carries.
		const stopRows = watchRows()

		cleanup(() => {
			stopRows()
			clearTimeout(again)
			clearStops()
		})
	},
	SettingsComponent,
})
