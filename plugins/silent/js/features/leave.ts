/**
 * Silent Leave - from Yumistra's Silent Leave (Freestyle-Valenced), GPL-3.0.
 *
 * Leaving a group DM tells everyone in it. Discord's own leave call takes a
 * `silent` flag that it never sets from the app; this sets it, so the group
 * disappears for him and the others are not told.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown

const GROUP_DM = 3

function isGroupDm(channelId: unknown): boolean {
	if (typeof channelId !== 'string') return false
	try {
		return (
			(Stores as any).ChannelStore?.getChannel?.(channelId)?.type === GROUP_DM
		)
	} catch {
		return false
	}
}

export function installSilentLeave(cleanup: Cleanup, on: () => boolean): void {
	const patched = new WeakSet<object>()

	cleanup(
		getModules(withProps<any>('closePrivateChannel'), (module: any) => {
			if (
				typeof module?.closePrivateChannel !== 'function' ||
				patched.has(module)
			)
				return
			patched.add(module)
			cleanup(
				instead(
					module,
					'closePrivateChannel',
					function (
						this: unknown,
						args: any[],
						original: (...a: any[]) => any,
					) {
						try {
							const [channelId, unselect] = args
							if (on() && isGroupDm(channelId)) {
								log('leave: left a group DM without telling anyone')
								return original.call(this, channelId, unselect ?? false, true)
							}
						} catch (error) {
							noteError('leave', error)
						}
						return original.apply(this, args)
					},
				),
			)
		}),
	)
}
