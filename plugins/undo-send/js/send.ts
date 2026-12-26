/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Where every message leaves the app.
 *
 * A normal send, a reply, a message with an attachment and a forward all reach
 * Discord through the same action, `sendMessage`, which is also the module that
 * carries `deleteMessage`. So one patch sees every one of them, and the chip
 * undoes the message through the same module Discord's own delete button uses.
 *
 * Two paths are not here and the settings page says so plainly: slash and app
 * commands, which go out as an interaction rather than a message, and anything
 * he sends from another device.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from './log'
import { arm } from './pending'
import { sentMessageId } from './sent'
import { settings } from './store'

type Any = Record<string, any>

/** The actions module, kept so the chip can call Discord's own delete. */
let actions: Any | null = null

export function messageActions(): Any | null {
	return actions
}

export function installSendWatch(
	cleanup: (fn: () => unknown) => unknown,
): void {
	try {
		cleanup(
			getModules(
				withProps('sendMessage', 'deleteMessage'),
				(module: Any) => {
					if (typeof module?.sendMessage !== 'function') return
					actions = module
					if (typeof module?.deleteMessage !== 'function') {
						log('the send action was found, but not the delete beside it')
					}
					try {
						cleanup(
							instead(
								module,
								'sendMessage',
								function (
									this: unknown,
									args: Any[],
									original: (...params: Any[]) => Any,
								) {
									// The result is handed back untouched: whatever was sent
									// stays exactly as sent, and whatever the caller does with the
									// promise it gets is still its own business.
									const result = Reflect.apply(original, this, args)
									try {
										watchSend(args, result)
									} catch (error) {
										noteError('send', error)
									}
									return result
								},
							),
						)
						log('watching the send button')
					} catch (error) {
						noteError('send patch', error)
					}
				},
				{ max: 1 } as never,
			),
		)
	} catch (error) {
		noteError('send lookup', error)
	}
}

/** Arms the chip once the send has an id to hold. */
function watchSend(args: Any[], result: unknown): void {
	const current = settings()
	if (!current.chip) return

	const channelId = typeof args?.[0] === 'string' ? args[0] : ''
	if (!channelId) return
	const draft = args?.[1] && typeof args[1] === 'object' ? (args[1] as Any) : {}

	// The action answers with a promise on every build seen so far, but a build
	// that answers with the message itself must not be left out.
	if (result && typeof (result as Any).then === 'function') {
		;(result as Promise<unknown>).then(
			answer => hold(channelId, draft, answer),
			error => noteError('send', error),
		)
		return
	}
	hold(channelId, draft, result)
}

function hold(channelId: string, draft: Any, answer: unknown): void {
	const messageId = sentMessageId(channelId, draft?.nonce, answer)
	if (!messageId) {
		log('a message went out, but nothing answered with its id')
		return
	}
	arm(channelId, messageId, settings().window * 1000)
}
