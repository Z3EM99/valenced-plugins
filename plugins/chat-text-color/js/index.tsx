/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from './log'
import { resetCounts, styleRow } from './rows'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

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
		log('Custom Text Color 1.0.6 started')

		cleanup(() => {
			bind(null)
			resetCounts()
		})

		// Every row the chat list draws comes from here, threads included. The
		// colour goes on the message the row carries, which is what the chat
		// view paints its text with.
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
								return styleRow(row as never)
							} catch (error) {
								noteError('row', error)
								return row
							}
						},
					),
				)

				log('watching the chat rows')
			}),
		)
	},
	SettingsComponent,
})
