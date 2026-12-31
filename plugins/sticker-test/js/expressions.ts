/*
 * Part of Floating Bubbles, free software under the GNU General Public License, version 3
 * or later. See the LICENSE file at the repository root.
 *
 * Server emoji and stickers in the panel.
 *
 * A message reaches the panel in one of two shapes, and both have to end up as a
 * picture.
 *
 * 1. Discord's own markup: a custom emoji is written <:name:id>, or <a:name:id>
 *    when it is animated, and a sticker the account can use arrives as a
 *    sticker_item. The native half already draws those: it turns a token into the
 *    emoji's picture and draws sticker items as images. (An animated token alone
 *    in a message was the one case it did not: its text check looks for "<:", and
 *    "<a:" does not match, so the raw token was printed. Every emoji this file
 *    hands over is therefore a placeholder with its picture beside it, which the
 *    native half draws for both kinds.)
 *
 * 2. A plain link. An account without Nitro cannot put a server emoji or a
 *    sticker in a message, so the plugins that lift that limit - Fake Nitro is
 *    the one he pointed at - send the expression as an ordinary link instead:
 *    [name](https://cdn.discordapp.com/emojis/<id>.webp?size=48&name=...) for an
 *    emoji, and a link to .../stickers/<id>.<png|gif>?size=160 for a sticker.
 *    The panel used to print that link as text, which is the gap this closes.
 *
 * An emoji, whichever way it was written, becomes one invisible placeholder and
 * one picture in the message's `emojis` list, in the order they appear: that is
 * the shape the native half draws. A sticker link leaves the text and becomes a
 * picture in the message's `images` list, so a message that is only a sticker is
 * a picture and not a line of URL.
 *
 * The message itself is never written to: these work on the copy of the text the
 * panel is handed, exactly like the mention and channel rewrites beside them.
 */

export interface EmojiLink {
	id: string
	name: string
	animated: boolean
}

export interface StickerLink {
	id: string
	extension: string
}

/** What the panel is handed for one message. */
export interface Drawn {
	/** The line, with a placeholder standing where each emoji picture goes. */
	text: string
	/** The pictures for those placeholders, in the order they appear. */
	emojis: string[]
	/** The stickers this line pointed at, drawn under the row. */
	stickers: string[]
}

/** The placeholder the native half swaps for a picture. */
export const PLACEHOLDER = '\uFFFC'

/** The two hosts the client serves an emoji or a sticker from. */
const HOST = String.raw`https?:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)`

const EMOJI_URL = new RegExp(String.raw`^${HOST}\/emojis\/(\d+)\.(webp|png|gif)(?:\?([^\s]*))?$`, 'i')
const STICKER_URL = new RegExp(String.raw`^${HOST}\/stickers\/(\d+)\.(png|gif|webp)(?:\?([^\s]*))?$`, 'i')

/** A query value, e.g. the name= a Fake Nitro link carries. */
function queryValue(query: string | undefined, key: string): string {
	if (!query) return ''
	for (const part of query.split('&')) {
		const at = part.indexOf('=')
		if (at <= 0) continue
		if (part.slice(0, at).toLowerCase() !== key) continue
		const raw = part.slice(at + 1)
		try {
			return decodeURIComponent(raw)
		} catch {
			return raw
		}
	}
	return ''
}

export function parseEmojiUrl(url: unknown): EmojiLink | null {
	if (typeof url !== 'string') return null
	const match = EMOJI_URL.exec(url.trim())
	if (!match) return null
	const extension = match[2].toLowerCase()
	const animated = extension === 'gif' || queryValue(match[3], 'animated').toLowerCase() === 'true'
	return { id: match[1], name: queryValue(match[3], 'name'), animated }
}

export function parseStickerUrl(url: unknown): StickerLink | null {
	if (typeof url !== 'string') return null
	const match = STICKER_URL.exec(url.trim())
	if (!match) return null
	return { id: match[1], extension: match[2].toLowerCase() }
}

/** The emoji's picture, at the size the native half draws an inline emoji. */
export function emojiPicture(link: EmojiLink): string {
	return `https://cdn.discordapp.com/emojis/${link.id}.${link.animated ? 'gif' : 'png'}?size=48`
}

/** The sticker's picture, at the size the chat draws a sticker. */
export function stickerPicture(link: StickerLink): string {
	return `https://cdn.discordapp.com/stickers/${link.id}.${link.extension}?size=160`
}

/** One tile in the panel's picker: what to draw, and the exact text a tap sends. */
export interface PickerItem {
	id: string
	name: string
	/** The server the emoji or sticker belongs to; empty when the store did not say. */
	guild: string
	picture: string
	send: string
}

/**
 * The emoji as an account without Nitro has to send it: a markdown link to its picture.
 *
 * This is the shape Fake Nitro puts on the wire, and the one parseEmojiUrl above reads back out, so
 * what the picker sends is what the panel draws and what Discord shows.
 */
export function emojiSendLink(emoji: { id: string; name: string; animated?: boolean }): string {
	const name = emoji.name || 'emoji'
	// An animated emoji is a GIF. Sent as .webp it came back as one still frame, which is what an
	// animated emoji that "does not animate" was.
	const extension = emoji.animated ? 'gif' : 'webp'
	return `[${name}](https://cdn.discordapp.com/emojis/${emoji.id}.${extension}?size=48&name=${encodeURIComponent(name)})`
}

/** The sticker as an account without Nitro has to send it: a plain link to the sticker itself. */
export function stickerSendLink(sticker: { id: string; extension: string }): string {
	return `https://media.discordapp.net/stickers/${sticker.id}.${sticker.extension}?size=160`
}

/**
 * One pass over the line, so the pictures stay in the order they appear.
 *
 * Four shapes, in this order inside the pattern: a markdown link, an animated
 * emoji token (which also looks like something in angle brackets, so it has to
 * come first), a URL in angle brackets (Discord wraps a link it should not
 * embed), and a bare URL. A non-animated token needs no work: the native half
 * already draws it.
 */
const PATTERN = new RegExp(
	String.raw`\[([^\]]*)\]\(\s*([^()\s]+)\s*\)` +
		String.raw`|<a:([\w~]+):(\d+)>` +
		String.raw`|<([^<>\s]+)>` +
		String.raw`|https?:\/\/[^\s<>()]+`,
	'gi',
)

/** A URL with the punctuation a sentence leaves on its tail taken off. */
function splitTail(url: string): { url: string; tail: string } {
	const match = /[.,;:!?]+$/.exec(url)
	if (!match) return { url, tail: '' }
	return { url: url.slice(0, -match[0].length), tail: match[0] }
}

/**
 * The line as the panel draws it, plus the pictures it needs.
 *
 * Links between backticks are left alone: a URL written in code is meant to be
 * read as a URL.
 */
export function draw(text: string): Drawn {
	const drawn: Drawn = { text: '', emojis: [], stickers: [] }
	if (typeof text !== 'string' || text.length === 0) return drawn

	const parts = text.split('`')
	for (let index = 0; index < parts.length; index += 1) {
		const part = parts[index]
		// The backticks come out of the split, so they go back in between the parts.
		if (index > 0) drawn.text += '`'
		// Odd parts are the inside of a code span.
		if (index % 2 === 1) {
			drawn.text += part
			continue
		}
		drawn.text += part.replace(
			PATTERN,
			(
				whole: string,
				label: string | undefined,
				markdownUrl: string | undefined,
				animatedName: string | undefined,
				animatedId: string | undefined,
				angleUrl: string | undefined,
			) => {
				if (animatedName && animatedId) {
					drawn.emojis.push(
						emojiPicture({ id: animatedId, name: animatedName, animated: true }),
					)
					return PLACEHOLDER
				}

				const raw = markdownUrl || angleUrl || (whole.slice(0, 4).toLowerCase() === 'http' ? whole : '')
				if (!raw) return whole
				const { url, tail } = splitTail(raw)

				const emoji = parseEmojiUrl(url)
				if (emoji) {
					drawn.emojis.push(emojiPicture({ ...emoji, name: emoji.name || label || '' }))
					return PLACEHOLDER + tail
				}

				const sticker = parseStickerUrl(url)
				if (sticker) {
					drawn.stickers.push(stickerPicture(sticker))
					return tail.trim() ? tail : ''
				}

				return whole
			},
		)
	}
	return drawn
}

/** The stickers a message's text points at, in the order they appear. */
export function stickerPictures(text: unknown): string[] {
	if (typeof text !== 'string' || text.length === 0) return []
	return draw(text).stickers
}

/**
 * A message written the same way however its emoji are spelled.
 *
 * A shortcode (:name:), Discord's token (<:name:id>) and a link to the emoji all
 * come out identical, so the copy the panel shows while a send settles can be
 * recognised as the same message when Discord's echo arrives.
 */
export function signatureText(text: string): string {
	if (typeof text !== 'string' || text.length === 0) return ''
	return draw(text)
		.text.replace(/<(a?):([\w~]+):(\d+)>/g, (_match, _animated: string, name: string) => `:${name}:`)
		.replace(/:([\w~]+):/g, (_match, name: string) => `:${name}:`)
		.replace(/\s+/g, ' ')
		.trim()
}
