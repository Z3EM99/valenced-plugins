/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from './log'
import { clearRoles, forgetNoted, styleRow } from './rows'
import { logJarStatus } from './native'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

/** How long after start the jar's status is read a second time. */
const STATUS_AGAIN_MS = 30_000

interface RowManager {
	prototype: {
		generate(args: unknown): unknown
	}
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		bind(jsonStorage)
		log('Role Text Color 1.0.8 started')

		// Twice, so his log shows whether the native half answers at start and whether
		// it is still there half a minute later.
		logJarStatus('at start')
		const again = setTimeout(() => logJarStatus('after 30s'), STATUS_AGAIN_MS)

		cleanup(() => {
			clearTimeout(again)
			bind(null)
			// The jar holds the last map it was given, so a stopped plugin has to take it
			// away: a gradient left behind would paint text for a plugin that is gone.
			clearRoles()
			forgetNoted()
		})

		// Every row the chat list draws comes from here, including messages in
		// threads. The colour goes on the message the row carries, which is what
		// the chat view paints its text with.
		cleanup(
			getModules(withName<RowManager>('RowManager'), RowManager => {
				const prototype = RowManager?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					log('RowManager.generate is missing, so nothing is coloured')
					return
				}

				cleanup(
					instead(
						prototype,
						'generate',
						function (
							this: unknown,
							args: any[],
							original: (...params: any[]) => any,
						) {
							const row = original.apply(this, args)
							try {
								return styleRow(row as never, args?.[0])
							} catch (error) {
								noteError('row', error)
								return row
							}
						},
					),
				)

				log("message text follows its author's top role")
			}),
		)
	},
	SettingsComponent,
})
