/*
 * Silent Leave, a port of "Silent Leave" by Yumistra (https://github.com/yumistra/Freestyle-Valenced).
 * Copyright (C) Yumistra. Changed for the combined Silent plugin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details, in the LICENSE file at the repository root.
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
