/*
 * Silent Messages, a port of "Silent Messages" by Yumistra (https://github.com/yumistra/Freestyle-Valenced).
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
