/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * The other half, and only so the display has something to draw: an account
 * without Nitro cannot send a server sticker or a server emoji, so the picker is
 * opened and what he picks is sent as a link to it. The link is what the display
 * half turns back into the sticker or the emoji.
 */

import { byImportedPath, filters, getModules, instead, real, Stores, before } from './runtime'
import { log, noteError, once } from './log'
import { emojiUrlFor, linkFor, markupFor, stickerUrlFor } from './links'
import { settings } from './store'

const EMOJI_SIZE = 48
const STICKER_SIZE = 160

/** The intentions Discord checks an emoji for before it goes into a message. */
function chatIntentions(): Set<any> | null {
	const constants = byImportedPath('modules/emojis/EmojiConstants.tsx')
	const intentions = constants?.EmojiIntention
	if (!intentions) return null
	const wanted = new Set<any>()
	if (intentions.CHAT != null) wanted.add(intentions.CHAT)
	if (intentions.AUTO_SUGGESTION != null) wanted.add(intentions.AUTO_SUGGESTION)
	return wanted.size > 0 ? wanted : null
}

/** The client's own reason an emoji cannot be used, asked with bypass so it answers. */
function reasonModule(): any {
	let found: any = null
	try {
		getModules(filters.withProps('getEmojiUnavailableReason'), (module: any) => {
			found = module
		})
	} catch {
		// No module, no check.
	}
	return found
}

function attachEmojiUnlock(cleanup: (fn: () => void) => void): void {
	const intentions = chatIntentions()
	try {
		cleanup(
			getModules(filters.withProps('getEmojiUnavailableReason'), (module: any) => {
				const target = module?.default ?? module
				if (typeof target?.getEmojiUnavailableReason !== 'function') {
					once('no-emoji-check', 'the emoji check is missing, so the picker stays locked')
					return
				}
				cleanup(
					instead(target, 'getEmojiUnavailableReason', function (this: any, args: any[], original: any) {
						if (!settings().sendEmojis) return original.apply(this, args)
						const options = args?.[0]
						if (!options || options.bypass) return original.apply(this, args)
						if (intentions && !intentions.has(options.intention)) return original.apply(this, args)
						return null
					}),
				)
				log('the emoji picker gives out emojis the account cannot use')
			}),
		)
	} catch (error) {
		noteError('emoji unlock', error)
	}

	// The picker draws its own lock on a row, so the categories are cleared too.
	try {
		const picker = byImportedPath('modules/emoji_picker/native/components/EmojiPickerList.tsx')
		const target = picker?.default ?? picker
		if (target) {
			cleanup(
				before(target, 'type', function (args: any[]) {
					if (!settings().sendEmojis) return args
					const props = args?.[0]
					for (const category of props?.categories ?? []) {
						if (category && 'emojisDisabled' in category) {
							category.emojisDisabled = new Set()
							category.isNitroLocked = false
						}
					}
					return args
				}),
			)
		}
	} catch (error) {
		noteError('picker unlock', error)
	}
}

function attachStickerUnlock(cleanup: (fn: () => void) => void): void {
	const module = byImportedPath('modules/stickers/StickerSendability.tsx')
	if (!module || typeof module.getStickerSendability !== 'function') {
		once('no-sticker-check', 'the sticker check is missing, so the sticker picker stays locked')
		return
	}

	const { SENDABLE, SENDABLE_WITH_PREMIUM, SENDABLE_WITH_BOOSTED_GUILD } = module.StickerSendability ?? {}
	try {
		cleanup(
			instead(module, 'getStickerSendability', function (this: any, args: any[], original: any) {
				const result = original.apply(this, args)
				if (!settings().sendStickers) return result
				if (result === SENDABLE_WITH_PREMIUM || result === SENDABLE_WITH_BOOSTED_GUILD) return SENDABLE
				return result
			}),
		)
		cleanup(
			instead(module, 'isSendableSticker', function (this: any, args: any[], original: any) {
				if (!settings().sendStickers) return original.apply(this, args)
				return module.getStickerSendability(...args) === SENDABLE
			}),
		)
		log('the sticker picker gives out stickers the account cannot use')
	} catch (error) {
		noteError('sticker unlock', error)
	}
}

/** Turns the emoji markup of every emoji he cannot use into a link to it. */
async function convertDraft(draft: any, channelId: string | undefined): Promise<void> {
	if (!settings().sendEmojis) return
	if (!draft || typeof draft.content !== 'string') return

	const style = settings().hyperlink
	const unusable: any[] = []

	if (Array.isArray(draft.invalidEmojis)) unusable.push(...draft.invalidEmojis)

	const reason = reasonModule()
	if (reason && Array.isArray(draft.validNonShortcutEmojis)) {
		let channel: any
		try {
			channel = Stores.ChannelStore?.getChannel?.(channelId)
		} catch {
			channel = undefined
		}
		for (const emoji of draft.validNonShortcutEmojis) {
			try {
				if (reason.getEmojiUnavailableReason({ channel, emoji, bypass: true }) !== null) unusable.push(emoji)
			} catch {
				// An emoji the check refuses to answer for is left alone.
			}
		}
	}

	if (unusable.length === 0) return

	let content = draft.content
	let converted = 0
	for (const emoji of unusable) {
		if (!emoji?.id) continue
		const markup = markupFor(emoji)
		if (!content.includes(markup)) continue
		const name = emoji.name ?? 'emoji'
		const url = emojiUrlFor(emoji.id, name, Boolean(emoji.animated), EMOJI_SIZE)
		content = content.split(markup).join(linkFor(url, name, style))
		converted += 1
	}

	if (converted === 0) return
	draft.content = content
	if (Array.isArray(draft.invalidEmojis)) draft.invalidEmojis = []
	if (Array.isArray(draft.validNonShortcutEmojis)) {
		const sent = new Set(unusable.map((emoji) => emoji?.id))
		draft.validNonShortcutEmojis = draft.validNonShortcutEmojis.filter((emoji: any) => !sent.has(emoji?.id))
	}
	once('converted', `an emoji the account cannot use was sent as a link (${converted})`)
}

function attachSendConversion(cleanup: (fn: () => void) => void): void {
	try {
		cleanup(
			getModules(filters.withProps('sendMessage'), (module: any) => {
				if (typeof module?.sendMessage === 'function') {
					cleanup(
						instead(module, 'sendMessage', async function (this: any, args: any[], original: any) {
							try {
								await convertDraft(args?.[1], args?.[0])
							} catch (error) {
								noteError('send', error)
							}
							return original.apply(this, args)
						}),
					)
				}
				if (typeof module?.editMessage === 'function') {
					cleanup(
						instead(module, 'editMessage', async function (this: any, args: any[], original: any) {
							try {
								await convertDraft(args?.[2], args?.[0])
							} catch (error) {
								noteError('edit', error)
							}
							return original.apply(this, args)
						}),
					)
				}
			}),
		)
	} catch (error) {
		noteError('send lookup', error)
	}
}

/** A sticker the account cannot use is sent as a message holding a link to it. */
function attachStickerConversion(cleanup: (fn: () => void) => void): void {
	try {
		cleanup(
			getModules(filters.withProps('sendStickers'), (module: any) => {
				if (typeof module?.sendStickers !== 'function') return
				cleanup(
					instead(module, 'sendStickers', async function (this: any, args: any[], original: any) {
						if (!settings().sendStickers) return original.apply(this, args)

						const [channelId, stickerIds, ...rest] = args
						if (!Array.isArray(stickerIds) || stickerIds.length === 0) return original.apply(this, args)

						let channel: any
						try {
							channel = Stores.ChannelStore?.getChannel?.(channelId)
						} catch {
							channel = undefined
						}

						const style = settings().hyperlink
						const keep: string[] = []
						const links: string[] = []

						for (const id of stickerIds) {
							let sticker: any
							try {
								sticker = Stores.StickersStore?.getStickerById?.(id)
							} catch {
								sticker = undefined
							}
							const usable = Boolean(
								sticker?.available && channel?.guild_id && sticker?.guild_id === channel.guild_id,
							)
							if (!sticker || usable) {
								keep.push(id)
								continue
							}
							const name = sticker.name ?? 'Sticker'
							const format = typeof sticker.format_type === 'number' ? sticker.format_type : 2
							if (format === 3) {
								once(`lottie ${id}`, `sticker ${id} is a Lottie animation and cannot be sent as a link`)
								continue
							}
							links.push(linkFor(stickerUrlFor(id, name, format, STICKER_SIZE), name, style))
						}

						if (links.length === 0) return original.apply(this, args)
						if (typeof module.sendMessage !== 'function') return original.apply(this, args)

						once('sticker-link', `a sticker the account cannot use was sent as a link (${links.length})`)
						const sent = await module.sendMessage(channelId, { content: links.join(' ') }, rest[0], rest[1])
						if (keep.length === 0) return sent
						args[1] = keep
						return original.apply(this, args)
					}),
				)
			}),
		)
	} catch (error) {
		noteError('sticker lookup', error)
	}
}

export function attachSend(cleanup: (fn: () => void) => void): void {
	attachEmojiUnlock(cleanup)
	attachStickerUnlock(cleanup)
	attachSendConversion(cleanup)
	attachStickerConversion(cleanup)
}
