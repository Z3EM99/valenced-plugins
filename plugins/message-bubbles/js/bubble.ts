/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Every decision the plugin makes about a message, as plain functions: which
 * chats are in scope, which are blacklisted, what colour a bubble takes, and the
 * style the bubble is drawn with. No React and no runtime imports, so the
 * harness exercises exactly the code the phone runs.
 *
 * The bubble layer draws the background, the corner radius, the transparency and
 * the border, and nothing else. It never sets a message's text colour: Role Text
 * Color owns that, and two plugins writing the same field would fight silently.
 */

import type { Settings } from './store'

/** A message, as far as this plugin cares about it. */
export interface MessageFacts {
	id?: string
	authorId?: string
	channelId?: string
	guildId?: string
}

/** What is known about the person who sent it. */
export interface AuthorFacts {
	/** The colour of that person's top role, as "#RRGGBB", or null in a DM. */
	roleColour?: string | null
}

export interface BubbleDecision {
	/** False leaves the message exactly as Discord draws it. */
	show: boolean
	/** Why, in one word, for the log. */
	reason: string
	/** The colour the bubble takes, "#RRGGBB". */
	colour?: string
}

const HEX = /^#?([0-9a-f]{6})$/i

/** A "#RRGGBB" colour from what a picker or a role gave us, or null. */
export function normaliseHex(value: unknown): string | null {
	if (typeof value !== 'string') return null
	const match = HEX.exec(value.trim())
	return match ? `#${match[1]!.toUpperCase()}` : null
}

/** The three channels of a hex colour, 0-255 each, or null. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
	const clean = normaliseHex(hex)
	if (!clean) return null
	return {
		r: Number.parseInt(clean.slice(1, 3), 16),
		g: Number.parseInt(clean.slice(3, 5), 16),
		b: Number.parseInt(clean.slice(5, 7), 16),
	}
}

/**
 * A hex colour as an rgba() string with the alpha a transparency value asks for:
 * 0 is solid, 100 is invisible. Out-of-range values are clamped rather than
 * passed on, because React Native paints nothing at all for a bad alpha.
 */
export function withTransparency(hex: string, transparency: number): string {
	const rgb = hexToRgb(hex)
	if (!rgb) return 'transparent'
	const t = Math.min(100, Math.max(0, Number.isFinite(transparency) ? transparency : 0))
	const alpha = Math.round((1 - t / 100) * 1000) / 1000
	return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`
}

/** A corner radius in dp, held to what a message can actually show. */
export function radiusPx(radius: number): number {
	if (!Number.isFinite(radius)) return 16
	return Math.round(Math.min(34, Math.max(0, radius)))
}

/**
 * Which chats are in scope. A DM has no guild, so `guildId` is what separates the
 * two, and an unknown guild on a message that came from a server channel is
 * resolved by the caller before it gets here.
 */
export function inScope(settings: Settings, isDm: boolean): boolean {
	if (settings.chats === 'both') return true
	if (settings.chats === 'dms') return isDm
	return !isDm
}

/** Whether this chat was left out by hand. */
export function isBlocked(
	settings: Settings,
	facts: { channelId?: string; guildId?: string },
): boolean {
	if (facts.guildId && settings.blockedServers.includes(facts.guildId)) return true
	if (!facts.guildId && facts.channelId && settings.blockedDms.includes(facts.channelId)) {
		return true
	}
	return false
}

/**
 * The colour one bubble takes.
 *
 * In Custom mode the user's own bubbles take `mine` and everyone else's take
 * `others`. In Role mode every bubble takes its sender's top role colour, the
 * user's included, and falls back to the custom colour for that side when the
 * person has no role carrying a colour.
 */
export function bubbleColour(
	settings: Settings,
	author: AuthorFacts,
	isMine: boolean,
): string {
	const mine = normaliseHex(settings.mine) ?? '#7C5CFF'
	const others = normaliseHex(settings.others) ?? '#2B7FFF'

	// Role mode is the person's top role colour for everyone, the user included,
	// so the two custom colours are not used there except as the fallback for a
	// person whose roles carry no colour.
	if (settings.mode === 'role') {
		return normaliseHex(author.roleColour) ?? (isMine ? mine : others)
	}

	return isMine ? mine : others
}

/**
 * The whole decision for one message, in the order the plugin applies it: the
 * chat's scope first, then the blacklist, then the colour. A message that fails
 * either check is drawn by Discord with nothing added.
 */
export function decide(
	settings: Settings,
	facts: MessageFacts,
	author: AuthorFacts,
	isMine: boolean,
): BubbleDecision {
	const isDm = !facts.guildId

	if (!inScope(settings, isDm)) {
		return { show: false, reason: isDm ? 'dm-out-of-scope' : 'server-out-of-scope' }
	}
	if (isBlocked(settings, facts)) {
		return { show: false, reason: 'blacklisted' }
	}

	const colour = bubbleColour(settings, author, isMine)
	if (!normaliseHex(colour)) return { show: false, reason: 'no-colour' }

	return { show: true, reason: 'bubble', colour }
}

/**
 * The colour the border takes: its own colour in custom mode, and the bubble's
 * own colour when it follows the fill, which is what keeps the approved look.
 */
export function borderColourFor(settings: Settings, fillColour: string): string {
	if (!settings.borderOn) return 'transparent'
	if (settings.borderMode === 'custom') {
		return normaliseHex(settings.borderColour) ?? fillColour
	}
	return fillColour
}

export interface BubbleStyle {
	backgroundColor: string
	borderWidth: number
	borderColor: string
	borderRadius: number
	paddingHorizontal: number
	paddingVertical: number
	alignSelf: 'flex-start' | 'stretch'
	maxWidth?: '100%'
}

/**
 * The style the bubble is drawn with: the fill's transparency on the background,
 * the border's transparency on the border, the radius on the corners, and the
 * width either hugging the text or taking the chat.
 */
export function bubbleStyle(settings: Settings, colour: string): BubbleStyle {
	const radius = radiusPx(settings.radius)
	const style: BubbleStyle = {
		backgroundColor: withTransparency(colour, settings.fill),
		borderWidth: settings.borderOn ? 1 : 0,
		borderColor: withTransparency(borderColourFor(settings, colour), settings.border),
		borderRadius: radius,
		// A little more side room than a plain line of text, and a little above and
		// below it, so the bubble reads as a shape rather than a highlight.
		paddingHorizontal: 13,
		paddingVertical: 9,
		alignSelf: settings.width === 'full' ? 'stretch' : 'flex-start',
	}
	if (settings.width === 'full') style.maxWidth = '100%'
	return style
}
