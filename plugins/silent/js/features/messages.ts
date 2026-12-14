/**
 * Silent Messages - from Yumistra's Silent Messages (Freestyle-Valenced),
 * GPL-3.0, which ports siguma's Revenge plugin.
 *
 * Discord keeps quiet for a message that starts with @silent. The plugin puts
 * that in front of what he sends, so the message arrives without a notification.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown

const PREFIX = '@silent '

export function installSilentMessages(
	cleanup: Cleanup,
	on: () => boolean,
): void {
	cleanup(
		getModules(
			withProps<any>('sendMessage', 'deleteMessage'),
			(module: any) => {
				if (typeof module?.sendMessage !== 'function') return
				cleanup(
					instead(
						module,
						'sendMessage',
						function (
							this: unknown,
							args: any[],
							original: (...a: any[]) => any,
						) {
							try {
								const [channelId, message] = args
								const content =
									typeof message?.content === 'string' ? message.content : ''
								// An attachment-only message has nothing to prefix, and a second prefix does nothing.
								if (
									on() &&
									content.trim().length > 0 &&
									!content.startsWith('@silent')
								) {
									const next = [...args]
									next[0] = channelId
									next[1] = { ...message, content: PREFIX + content }
									return original.apply(this, next)
								}
							} catch (error) {
								noteError('messages', error)
							}
							return original.apply(this, args)
						},
					),
				)
			},
			{ max: 1 } as any,
		),
	)
}
