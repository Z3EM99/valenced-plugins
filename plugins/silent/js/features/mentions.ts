/**
 * Silent Mentions - from Yumistra's Silent Mentions (Freestyle-Valenced),
 * GPL-3.0.
 *
 * Mentions stay in the message, but Discord is told not to notify anyone about
 * them: the same `allowed_mentions` an empty ping list gives a bot or a webhook.
 * Replies are not announced either.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown

export function installSilentMentions(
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
								if (on()) {
									// The options are the fourth argument; a missing third one is Discord's "wait".
									const next = [...args]
									if (next.length < 3) next[2] = true
									const options =
										next[3] && typeof next[3] === 'object' ? next[3] : {}
									next[3] = {
										...options,
										allowedMentions: { parse: [], replied_user: false },
									}
									return original.apply(this, next)
								}
							} catch (error) {
								noteError('mentions', error)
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
