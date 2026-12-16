/*
 * Part of Shortcuts, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { expandMessage } from './expand'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Shortcuts 1.0.12 started')

		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		// The only place the shortcuts are applied: the message on its way out.
		// Nothing touches the message bar, so nothing can fight his typing.
		cleanup(
			getModules(
				withProps('sendMessage', 'deleteMessage'),
				(module: any) => {
					if (typeof module?.sendMessage !== 'function') return
					cleanup(
						instead(module, 'sendMessage', function (this: unknown, args: any[], original: any) {
							try {
								const [channelId, message] = args
								const content =
									typeof message?.content === 'string' ? message.content : ''
								const expanded = expandMessage(content)
								if (expanded) {
									const next = [...args]
									next[0] = channelId
									next[1] = { ...message, content: expanded }
									return Reflect.apply(original, this, next)
								}
							} catch (error) {
								noteError('send', error)
							}
							return Reflect.apply(original, this, args)
						}),
					)
					log('watching the send button')
				},
				{ max: 1 } as never,
			),
		)
	},
	SettingsComponent,
})
