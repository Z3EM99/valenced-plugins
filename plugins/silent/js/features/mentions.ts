/*
 * Silent Mentions, a port of "Silent Mentions" by Yumistra (https://github.com/yumistra/Freestyle-Valenced).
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
