/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Taking the message back.
 *
 * The delete goes through Discord's own `deleteMessage`, the same call the
 * message's own delete option makes, so the list updates the way any delete
 * does and the permission is Discord's to check, not the plugin's. What it can
 * not do is unsee the message: anyone who already read it has read it. The chip
 * says "Removed" for that reason and never "unseen".
 */
import { log, noteError } from './log'
import { messageActions } from './send'

export async function removeMessage(
	channelId: string,
	messageId: string,
): Promise<boolean> {
	const actions = messageActions()
	if (typeof actions?.deleteMessage !== 'function') {
		log('no delete action was found, so the message was left alone')
		return false
	}

	try {
		await actions.deleteMessage(channelId, messageId)
		log(`removed ${messageId}`)
		return true
	} catch (error) {
		noteError('delete', error)
		return false
	}
}
