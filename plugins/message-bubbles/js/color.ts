/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The role colour of a message's author, ported from his Role Text Color plugin
 * (com.z3em99.role-text-color 1.0.4) so this plugin can offer the same colour
 * behind one switch. The logic is unchanged: the row's own role colour first, then
 * the member's top coloured role, then the colour the name is drawn in.
 */

import { Stores, Tokens, processColor } from './runtime'


/**
 * A role's colours. Discord keeps the plain one in `colorString` and, for a
 * role with more than one colour, the same three fields the client uses for a
 * gradient role name.
 */
interface ColorStrings {
	primaryColor?: string | null
	secondaryColor?: string | null
	tertiaryColor?: string | null
}

interface RoleLike {
	id?: string
	position?: number
	color?: number
	colorString?: string | null
	colorStrings?: ColorStrings | null
}

interface MemberLike {
	colorRoleId?: string | null
	highestRoleId?: string | null
	colorString?: string | null
	colorStrings?: ColorStrings | null
	roles?: unknown
}

interface GuildLike {
	roles?: Record<string, RoleLike> | Map<string, RoleLike>
}

/** Every field a message row has been seen to carry a colour in. */
interface MessageLike {
	textColor?: number | null
	roleColor?: number | null
	usernameColor?: number | null
	authorColor?: number | null
	nameColor?: number | null
	displayNameColor?: number | null
	colorString?: string | null
}

/** The colour to draw, where it came from, and whether the role has more than one. */
export interface RoleText {
	color: number
	gradient: boolean
	source: string
}

/** Why a message got no colour, for the log. */
export type RoleTextResult =
	| RoleText
	| { color: null; reason: string; member: boolean }

const stores = (): Record<string, any> => {
	try {
		return Stores as unknown as Record<string, any>
	} catch {
		return {}
	}
}

/** A hex string, or a plain colour number, as the int the chat view takes. */
function toInt(value: unknown): number | null {
	if (value == null || value === '') return null
	try {
		const processed = processColor(value as never)
		if (typeof processed === 'number') return processed
	} catch {
		// No colour converter on this build: a plain number still works.
	}
	return typeof value === 'number' ? value : null
}

function firstInt(...values: unknown[]): number | null {
	for (const value of values) {
		const color = toInt(value)
		if (color != null && color !== 0) return color
	}
	return null
}

function primaryOf(role: RoleLike | undefined): string | number | null {
	if (!role) return null
	const primary = role.colorStrings?.primaryColor
	if (typeof primary === 'string' && primary.length > 0) return primary
	if (typeof primary === 'number' && primary !== 0) return primary
	if (typeof role.colorString === 'string' && role.colorString.length > 0) {
		return role.colorString
	}
	if (typeof role.color === 'number' && role.color > 0) return role.color
	return null
}

function hasGradient(colors: ColorStrings | null | undefined): boolean {
	if (!colors) return false
	return Boolean(colors.secondaryColor || colors.tertiaryColor)
}

function roleById(
	guild: GuildLike | undefined,
	id: string,
): RoleLike | undefined {
	const roles = guild?.roles
	if (!roles) return undefined
	if (typeof (roles as Map<string, RoleLike>).get === 'function') {
		return (roles as Map<string, RoleLike>).get(id)
	}
	return (roles as Record<string, RoleLike>)[id]
}

/** The member's role ids, whichever shape the record holds them in. */
function roleIds(member: MemberLike): string[] {
	const roles = member?.roles
	if (Array.isArray(roles)) {
		return roles
			.map(entry =>
				typeof entry === 'string' ? entry : (entry as RoleLike)?.id,
			)
			.filter((id): id is string => typeof id === 'string')
	}
	if (roles && typeof (roles as Map<string, unknown>).keys === 'function') {
		return Array.from((roles as Map<string, unknown>).keys()).filter(
			(id): id is string => typeof id === 'string',
		)
	}
	return []
}

/**
 * The role that gives the member their colour: the one Discord already picked
 * for their name when it says which, and otherwise the highest of their roles
 * that has a colour.
 */
function colorRole(
	guild: GuildLike | undefined,
	member: MemberLike,
): RoleLike | undefined {
	for (const id of [member?.colorRoleId, member?.highestRoleId]) {
		if (typeof id !== 'string' || id.length === 0) continue
		const role = roleById(guild, id)
		if (role && primaryOf(role) != null) return role
	}

	let best: RoleLike | undefined
	let bestPosition = -Infinity
	for (const id of roleIds(member)) {
		const role = roleById(guild, id)
		if (!role || primaryOf(role) == null) continue
		const position = typeof role.position === 'number' ? role.position : 0
		if (position > bestPosition) {
			bestPosition = position
			best = role
		}
	}
	return best
}

/** The theme's own message text colour, so a default name colour is never copied. */
function defaultTextColor(): number | null {
	try {
		const theme = stores().ThemeStore?.theme
		const { colors, internal } = (Tokens as any).default ?? {}
		if (!colors || !internal) return null
		for (const name of ['TEXT_NORMAL', 'TEXT_DEFAULT', 'TEXT_PRIMARY']) {
			const token = colors[name]
			if (!token) continue
			const resolved = internal.resolveSemanticColor(theme, token)
			const color = toInt(resolved)
			if (color != null) return color
		}
	} catch {
		// No theme colours to compare against.
	}
	return null
}

/**
 * The colour a message's text should take in this server, or the reason it
 * keeps Discord's own. The row's own role colour is read first, so the colour
 * does not depend on whether this device has the author's member record.
 */
export function roleText(
	guildId: string,
	userId: string,
	message: MessageLike,
): RoleTextResult {
	let member: MemberLike | undefined
	let guild: GuildLike | undefined
	try {
		member = stores().GuildMemberStore?.getMember?.(guildId, userId)
	} catch {
		member = undefined
	}
	try {
		guild = stores().GuildStore?.getGuild?.(guildId)
	} catch {
		guild = undefined
	}

	const role = member ? colorRole(guild, member) : undefined
	const gradient =
		hasGradient(role?.colorStrings) || hasGradient(member?.colorStrings)

	const sources: Array<[string, unknown]> = [
		// Discord's own role colour for this message's author.
		['row roleColor', message.roleColor],
		['role', primaryOf(role)],
		['member colors', member?.colorStrings?.primaryColor],
		['member colorString', member?.colorString],
		['row colorString', message.colorString],
	]

	for (const [source, value] of sources) {
		const color = firstInt(value)
		if (color != null) return { color, gradient, source }
	}

	// Last: the colour the name is drawn in, which is the role colour on builds
	// where the row does not carry one of its own. A name colour that is only
	// the plain text colour is skipped, so an author with no coloured role keeps
	// Discord's own text colour.
	const nameColor = firstInt(
		message.usernameColor,
		message.authorColor,
		message.nameColor,
		message.displayNameColor,
	)
	if (nameColor != null) {
		const plain = firstInt(message.textColor) ?? defaultTextColor()
		if (plain == null || nameColor !== plain) {
			return { color: nameColor, gradient, source: 'name colour' }
		}
	}

	return {
		color: null,
		member: member != null,
		reason: member == null ? 'no member record' : 'member has no colour',
	}
}
