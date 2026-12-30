/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * What a link to a Discord emoji or sticker is, and what a message carrying one
 * looks like once it is drawn as the thing it points at.
 *
 * This is the whole display half and it has no runtime in it: the client's own
 * emoji and sticker URL builders come in as arguments, so a harness can check
 * every branch without a phone.
 */

export interface ParsedLink {
	kind: 'emojis' | 'stickers'
	id: string
	extension: string
	name: string
	animated: boolean
}

/** Both hosts the client serves an emoji or a sticker from. */
const CDN = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/(emojis|stickers)\/(\d+)\.(\w+)/

export function parseLink(url: unknown): ParsedLink | null {
	if (typeof url !== 'string') return null
	const match = CDN.exec(url)
	if (!match) return null

	const extension = match[3].toLowerCase()
	const raw = /[?&]name=([^&#]*)/.exec(url)?.[1]
	let name = ''
	if (raw) {
		try {
			name = decodeURIComponent(raw)
		} catch {
			name = raw
		}
	}
	return {
		kind: match[1] as ParsedLink['kind'],
		id: match[2],
		extension,
		name,
		animated: extension === 'gif' || /[?&]animated=true(?:[&#]|$)/.test(url),
	}
}

/** What a link to an expression looks like once sent. */
export function linkFor(
	url: string,
	name: string,
	style: 'name' | 'plain' | 'invisible',
): string {
	if (style === 'plain') return url
	if (style === 'invisible') return `[\u2800](${url})`
	return `[${name}](${url})`
}

/** The emoji's own markup, which is what the client's send check looks at. */
export function markupFor(emoji: { id: string; name?: string; animated?: boolean }): string {
	const name = (emoji?.name ?? '').replace(/~\d+$/, '')
	return `<${emoji?.animated ? 'a' : ''}:${name}:${emoji?.id}>`
}

export function emojiUrlFor(
	id: string,
	name: string,
	animated: boolean,
	size: number,
): string {
	return `https://cdn.discordapp.com/emojis/${id}.webp?size=${size}&name=${encodeURIComponent(name)}${animated ? '&animated=true' : ''}`
}

export function stickerUrlFor(
	id: string,
	name: string,
	formatType: number,
	size: number,
): string {
	const extension = formatType === 4 ? 'gif' : 'png'
	return `https://media.discordapp.net/stickers/${id}.${extension}?size=${size}&name=${encodeURIComponent(name)}`
}

/** The format type a sticker link points at, from its extension. */
export function formatTypeFor(extension: string): number {
	if (extension === 'gif') return 4
	if (extension === 'json') return 3
	return 2
}

export interface DisplayDeps {
	/** Whether emoji links are drawn as emojis. */
	emojis: boolean
	/** Whether sticker links are drawn as stickers. */
	stickers: boolean
	/** The client's own emoji URL builder. */
	emojiUrl: (args: { id: string; animated: boolean; size: number }) => string
	/** The client's own sticker asset URL builder, when it has one. */
	stickerUrl?: (sticker: any) => string | null | undefined
	/** The client's own sticker record, so the name and format are the real ones. */
	stickerById?: (id: string) => any
	/** Told once when a sticker cannot be drawn (a Lottie sticker has no image). */
	onSkip?: (id: string) => void
}

const EMOJI_SIZE = 48
const STICKER_SIZE = 160
const JUMBO_MAX = 30

function isEmptyText(node: any): boolean {
	return node?.type === 'text' && typeof node?.content === 'string' && !node.content.trim()
}

function emojiNode(link: ParsedLink, deps: DisplayDeps): any {
	const name = link.name || 'emoji'
	return {
		type: 'customEmoji',
		id: link.id,
		alt: name,
		src: deps.emojiUrl({ id: link.id, animated: link.animated, size: EMOJI_SIZE }),
		frozenSrc: deps.emojiUrl({ id: link.id, animated: false, size: EMOJI_SIZE }),
	}
}

function stickerNode(link: ParsedLink, deps: DisplayDeps): any | null {
	const known = deps.stickerById?.(link.id)
	const formatType = typeof known?.format_type === 'number' ? known.format_type : formatTypeFor(link.extension)
	if (formatType === 3) {
		// A Lottie sticker is a vector animation the chat view cannot draw from a link.
		deps.onSkip?.(link.id)
		return null
	}

	const name = known?.name ?? link.name ?? 'Sticker'
	const sticker: any = {
		id: link.id,
		name,
		format_type: formatType,
		asset: link.id,
		width: STICKER_SIZE,
		height: STICKER_SIZE,
		renderMode: 0,
		accessibilityLabel: name,
		accessibilityHint: '',
	}
	let url: string | undefined | null
	try {
		url = deps.stickerUrl?.(sticker)
	} catch {
		url = undefined
	}
	sticker.url = url || stickerUrlFor(link.id, name, formatType, STICKER_SIZE)
	return sticker
}

interface Walk {
	nodes: any[]
	changed: boolean
	emojis: Set<string>
	stickers: Map<string, any>
}

function walk(nodes: any[], deps: DisplayDeps, out: Walk): any[] {
	const result: any[] = []
	let changed = false

	for (const node of nodes) {
		if (node?.type === 'link') {
			const link = parseLink(node.target)
			if (link?.kind === 'emojis' && deps.emojis) {
				out.emojis.add(link.id)
				result.push(emojiNode(link, deps))
				changed = true
				continue
			}
			if (link?.kind === 'stickers' && deps.stickers) {
				const sticker = stickerNode(link, deps)
				if (sticker) {
					out.stickers.set(link.id, sticker)
					changed = true
					continue
				}
			}
			result.push(node)
			continue
		}

		if (Array.isArray(node?.content)) {
			const inner = walk(node.content, deps, out)
			if (inner !== node.content) {
				result.push({ ...node, content: inner })
				changed = true
				continue
			}
		}
		result.push(node)
	}

	return changed ? result : nodes
}

function trimEmptyText(nodes: any[]): any[] {
	let start = 0
	let end = nodes.length
	while (start < end && isEmptyText(nodes[start])) start++
	while (end > start && isEmptyText(nodes[end - 1])) end--
	return start === 0 && end === nodes.length ? nodes : nodes.slice(start, end)
}

/** Whether a message is nothing but emojis, which Discord draws larger. */
function onlyEmojis(nodes: any[]): boolean {
	let count = 0
	for (const node of nodes) {
		if (node?.type === 'emoji' || node?.type === 'customEmoji') count++
		else if (!isEmptyText(node)) return false
	}
	return count > 0 && count <= JUMBO_MAX
}

/**
 * The message as the chat view should draw it, or null when there is nothing to
 * change. The message handed in is never written to: a new one comes back.
 */
export function realifyMessage(message: any, deps: DisplayDeps): any | null {
	if (!message || typeof message !== 'object') return null

	const out: Walk = { nodes: [], changed: false, emojis: new Set(), stickers: new Map() }
	const before = message.content
	let content: any = before

	if (Array.isArray(before)) {
		content = trimEmptyText(walk(before, deps, out))
	}

	let embeds: any[] | null = null
	const rawEmbeds = message.embeds
	if (Array.isArray(rawEmbeds) && deps.stickers) {
		const kept: any[] = []
		let dropped = false
		for (const embed of rawEmbeds) {
			const type = embed?.type
			if (type !== 'image' && type !== 'gifv') {
				kept.push(embed)
				continue
			}
			const link = parseLink(embed?.url)
			if (!link) {
				kept.push(embed)
				continue
			}
			if (link.kind === 'stickers') {
				const sticker = stickerNode(link, deps)
				if (sticker) {
					out.stickers.set(link.id, sticker)
					dropped = true
					continue
				}
				kept.push(embed)
				continue
			}
			// An emoji link that Discord turned into an image embed.
			if (Array.isArray(content) && content.length > 0) {
				kept.push(embed)
				continue
			}
			if (deps.emojis) {
				out.emojis.add(link.id)
				content = [emojiNode(link, deps)]
				dropped = true
				continue
			}
			kept.push(embed)
		}
		if (dropped) embeds = kept
	}

	const stickers = new Map(out.stickers)
	const changedContent = content !== before
	if (!changedContent && embeds == null && stickers.size === 0) return null

	let nextContent = content
	if (Array.isArray(nextContent) && onlyEmojis(nextContent)) {
		nextContent = nextContent.map((node) => ({ ...node, jumboable: true }))
	}

	const next: any = { ...message, content: nextContent }
	if (embeds != null) {
		next.embeds = embeds
		if (embeds.length === 0 && !message.attachments?.length) {
			next.useAttachmentGridLayout = false
			next.useAttachmentUploadPreview = false
		}
	}
	if (stickers.size > 0) {
		const existing = Array.isArray(message.stickers)
			? message.stickers
			: Array.isArray(message.stickers?.toArray?.())
				? message.stickers.toArray()
				: []
		next.stickers = [...existing, ...stickers.values()]
	}
	return next
}
