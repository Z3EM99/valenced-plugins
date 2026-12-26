/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Where every message leaves the app, and where it is caught.
 *
 * A normal send, a reply, a message with an attachment and a forward all reach
 * Discord through the same action, `sendMessage`. Instead of letting it through
 * and deleting afterwards, the call is held: the original action is kept and
 * only called when the window runs out. Undo never lets it through at all, so
 * nothing is ever deleted and nothing has to be unseen.
 *
 * The action's promise is returned unresolved while the message waits, and it
 * settles when the message really goes. On Undo it settles with nothing, which
 * is the quiet answer: there is no message to hand back, and no error to show.
 *
 * Two paths are not here, and the settings page no longer claims otherwise:
 * slash and app commands go out as an interaction rather than a message, and
 * anything he sends from another device never passes through this phone.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { restoreText } from './composer'
import { log, noteError } from './log'
import { hold } from './pending'
import { holdingIn, settings } from './store'

type Any = Record<string, any>

/** The actions module, kept so a held message can be let go from anywhere. */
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
									try {
										const chat = typeof args?.[0] === 'string' ? args[0] : ''
										if (settings().chip && holdingIn(chat)) {
											return catchSend(this, args, original)
										}
									} catch (error) {
										noteError('send', error)
									}
									// Anything the hold cannot handle goes out the way it always did.
									return Reflect.apply(original, this, args)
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

/** Holds one send for the window, and hands back its promise. */
function catchSend(
	self: unknown,
	args: Any[],
	original: (...params: Any[]) => Any,
): unknown {
	const channelId = typeof args?.[0] === 'string' ? args[0] : ''
	const draft = args?.[1] && typeof args[1] === 'object' ? (args[1] as Any) : {}
	const text = typeof draft.content === 'string' ? draft.content : ''
	// What the chip shows him while the message waits. A message with no words
	// still says what it is carrying, so an attachment is never a blank chip.
	const files = Array.isArray(draft.attachmentsToUpload)
		? draft.attachmentsToUpload.length
		: 0
	const preview =
		text.trim().length > 0
			? text
			: files === 1
				? 'One attachment'
				: files > 1
					? `${files} attachments`
					: ''
	// Without a chat there is nothing to hold against, and a send with no id to
	// put back is not worth catching.
	if (!channelId) return Reflect.apply(original, self, args)

	const windowMs = settings().window * 1000

	return new Promise<unknown>((resolve, reject) => {
		hold({
			channelId,
			text,
			preview,
			windowMs,
			release: () => {
				try {
					Promise.resolve(Reflect.apply(original, self, args)).then(
						resolve,
						reject,
					)
				} catch (error) {
					noteError('send', error)
					reject(error)
				}
			},
			restore: () => {
				if (!restoreText(text)) {
					log('the message did not go, and its text could not be put back')
				}
				resolve(undefined)
			},
		})
	})
}
