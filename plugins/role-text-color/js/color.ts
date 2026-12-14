/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { processColor } from 'react-native'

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

interface MessageLike {
	colorString?: string | null
	roleColor?: number | null
}

/** The colour to draw, and whether the role behind it has more than one. */
export interface RoleText {
	color: number
	gradient: boolean
}

/** A hex string, or a plain colour number, as the int the chat view takes. */
function toInt(value: string | number | null | undefined): number | null {
	if (value == null || value === '') return null
	try {
		const processed = processColor(value as never)
		return typeof processed === 'number' ? processed : null
	} catch {
		return null
	}
}

function primaryOf(role: RoleLike | undefined): string | number | null {
	if (!role) return null
	const primary = role.colorStrings?.primaryColor
	if (typeof primary === 'string' && primary.length > 0) return primary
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

function roleById(guild: GuildLike | undefined, id: string): RoleLike | undefined {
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

/**
 * The colour a message's text should take in this server, or null to leave it
 * as Discord drew it: no member, no colour on any role, or a colour the view
 * cannot take.
 */
export function roleText(
	guildId: string,
	userId: string,
	message: MessageLike,
): RoleText | null {
	let member: MemberLike | undefined
	let guild: GuildLike | undefined
	try {
		member = (Stores as Record<string, any>).GuildMemberStore?.getMember?.(
			guildId,
			userId,
		)
	} catch {
		member = undefined
	}
	try {
		guild = (Stores as Record<string, any>).GuildStore?.getGuild?.(guildId)
	} catch {
		guild = undefined
	}

	const role = member ? colorRole(guild, member) : undefined
	const hex =
		primaryOf(role) ??
		member?.colorStrings?.primaryColor ??
		member?.colorString ??
		message?.colorString ??
		message?.roleColor ??
		null

	const color = toInt(hex)
	if (color == null) return null

	return {
		color,
		gradient:
			hasGradient(role?.colorStrings) || hasGradient(member?.colorStrings),
	}
}
