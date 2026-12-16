/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { expandMessage, queueCheck } from './expand'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Settings } from './store'

const stores = () => Stores as unknown as Record<string, any>

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Snippets 1.0.0 started')

		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		// The message bar redraws on every keystroke, which is the moment to look
		// for a shortcut that has just been finished with a space.
		cleanup(
			getModules(
				withName('ChatInput'),
				(module: any) => {
					if (typeof module?.type !== 'function') return
					cleanup(
						instead(module, 'type', function (this: unknown, args: any[], original: any) {
							const tree = Reflect.apply(original, this, args)
							try {
								queueCheck()
							} catch {
								// A missed keystroke is picked up by the next one.
							}
							return tree
						}),
					)
					log('watching the message bar')
				},
				{ max: 1 } as never,
			),
		)

		// The draft store says the same thing, for builds where the bar does not redraw.
		try {
			const draft = stores()?.DraftStore
			if (typeof draft?.addChangeListener === 'function') {
				const listener = () => queueCheck()
				draft.addChangeListener(listener)
				cleanup(() => {
					draft.removeChangeListener?.(listener)
				})
				log('following the draft')
			}
		} catch (error) {
			noteError('draft store', error)
		}

		// Sending a bare shortcut still works, in case the bar never expanded it.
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
