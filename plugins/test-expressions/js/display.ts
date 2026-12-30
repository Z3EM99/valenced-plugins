/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * The display half: a message that carries a link to an emoji or a sticker is
 * drawn as the emoji or the sticker itself.
 *
 * The chat draws no per-message view in JavaScript, but every row comes out of
 * one factory, RowManager.generate - the same place Role Text Color and Custom
 * Text Color patch. The row's message is replaced with a copy whose content has
 * been rewritten: a link node becomes an emoji node, and a sticker link becomes
 * a sticker on the message, which is exactly how Discord draws one it can use.
 */

import { filters, getModules, instead, Stores } from './runtime'
import { log, noteError, once } from './log'
import { realifyMessage } from './links'
import { settings } from './store'

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

let emojiUrlModule: any = null
let stickerUrlModule: any = null

function emojiUrl(args: { id: string; animated: boolean; size: number }): string {
	return emojiUrlModule.getEmojiURL(args)
}

function stickerUrl(sticker: any): string | undefined {
	return stickerUrlModule.getStickerAssetUrl(sticker) ?? undefined
}

function stickerById(id: string): any {
	try {
		return Stores.StickersStore?.getStickerById?.(id)
	} catch {
		return undefined
	}
}

/** The row as it should be drawn, or the row as it came when nothing changes. */
function dress(row: any): any {
	if (!row || row.type !== MESSAGE_ROW || !row.message) return row
	if (!emojiUrlModule) {
		once('no-emoji-url', 'the client has no emoji URL builder, so nothing can be drawn')
		return row
	}

	const current = settings()
	if (!current.emojis && !current.stickers) return row

	const deps = {
		emojis: current.emojis,
		stickers: current.stickers,
		emojiUrl,
		stickerUrl: stickerUrlModule ? stickerUrl : undefined,
		stickerById,
		onSkip: (id: string) => once(`lottie ${id}`, `sticker ${id} is a Lottie animation and cannot be drawn`),
	}

	const message = realifyMessage(row.message, deps)
	if (message) {
		once('drew', 'a message was drawn with its emoji or sticker')
		row.message = message
	}

	const referenced = row.message?.referencedMessage
	if (referenced?.message) {
		const quoted = realifyMessage(referenced.message, { ...deps, stickers: false })
		if (quoted) {
			row.message = {
				...row.message,
				referencedMessage: { ...referenced, message: quoted },
			}
		}
	}

	return row
}

export function attachDisplay(cleanup: (fn: () => void) => void): void {
	try {
		cleanup(
			getModules(filters.withProps('getEmojiURL'), (module: any) => {
				emojiUrlModule = module
				log('the emoji URL builder was found')
			}),
		)
	} catch (error) {
		noteError('emoji URL lookup', error)
	}

	try {
		cleanup(
			getModules(filters.withProps('getStickerAssetUrl'), (module: any) => {
				stickerUrlModule = module
				log('the sticker URL builder was found')
			}),
		)
	} catch (error) {
		noteError('sticker URL lookup', error)
	}

	try {
		cleanup(
			getModules(filters.withName('RowManager'), (manager: any) => {
				const prototype = manager?.default?.prototype ?? manager?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					once('no-rows', 'RowManager.generate is missing, so no message can be drawn')
					return
				}

				cleanup(
					instead(prototype, 'generate', function (this: any, args: any[], original: any) {
						const row = original.apply(this, args)
						try {
							return dress(row)
						} catch (error) {
							noteError('row', error)
							return row
						}
					}),
				)
				log('watching the chat rows')
			}),
		)
	} catch (error) {
		noteError('row lookup', error)
	}
}
