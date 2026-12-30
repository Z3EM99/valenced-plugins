/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * What this client keeps on a role, written to the log.
 *
 * Discord's API carries a primary, a secondary and a tertiary colour on a role, and
 * the question this answers is whether this client keeps all three where a plugin can
 * read them. So every key is written whether it is there or not: "absent" means the
 * client does not keep that key at all, which is a different answer from a null value.
 */

import { Stores } from './runtime.ts'
import { log } from './log.ts'
import { colourStops, dropAuthorStops, pushStops, setAuthorStops } from './stops.ts'

const PROBE_KEYS = [
	'color',
	'colors',
	'colorString',
	'colorStrings',
	'primaryColor',
	'secondaryColor',
	'tertiaryColor',
]

/** One value, as a short line, or plainly absent when the key is not there. */
export function probeValue(source: any, key: string): string {
	try {
		if (!source || typeof source !== 'object') return 'absent'
		if (!(key in source)) return 'absent'
		const value = (source as any)[key]
		if (value === null) return 'null'
		if (value === undefined) return 'undefined'
		if (typeof value === 'object') {
			const text = JSON.stringify(value)
			if (typeof text !== 'string') return 'unreadable'
			return text.length > 180 ? `${text.slice(0, 180)}...` : text
		}
		return String(value)
	} catch {
		return 'unreadable'
	}
}

/** Every key this probe asks about, in one run of text. */
export function probeFields(source: any): string {
	return PROBE_KEYS.map(key => `${key}=${probeValue(source, key)}`).join(' ')
}

/** The server he is in, by whichever of the client's own answers is there. */
export function probeGuildId(): string {
	const tries: Array<() => any> = [
		() => (Stores as any).SelectedGuildStore?.getGuildId?.(),
		() => (Stores as any).SelectedGuildStore?.getState?.()?.guildId,
		() => (Stores as any).GuildStore?.getGuildId?.(),
	]
	for (const attempt of tries) {
		try {
			const id = attempt()
			if (typeof id === 'string' && id.length > 0) return id
		} catch {
			// A store this client does not have is one answer fewer, not a failure.
		}
	}
	try {
		const guilds = (Stores as any).GuildStore?.getGuilds?.() ?? {}
		const first = Object.keys(guilds)[0]
		if (first) return first
	} catch {
		// Nothing to read.
	}
	return ''
}

/** The roles of one server, as a list, by whichever of the client's own answers is there. */
/** Anything the client keeps a set of roles in, as a list. */
export function asList(value: any): any[] {
	if (!value) return []
	if (Array.isArray(value)) return value.filter(Boolean)
	try {
		if (typeof value.values === 'function') return Array.from(value.values()).filter(Boolean)
	} catch {
		// Not a map after all.
	}
	if (typeof value === 'object') return Object.values(value).filter(Boolean)
	return []
}

/**
 * The roles the guild carries on its own record.
 *
 * Read first, because on his phone the role store answered nothing and the guild
 * itself is where this client keeps them.
 */
export function guildRoles(guild: any): any[] {
	const own = asList(guild?.roles)
	if (own.length > 0) return own
	// A build that keeps them under another name on the same record.
	return asList(guild?.guildRoles)
}

/** The roles the role store answers with, by whichever method this build has. */
export function storeRoles(guildId: string): any[] {
	let store: any = null
	try {
		store = (Stores as any).GuildRoleStore
	} catch {
		store = null
	}
	if (!store) return []
	const tries: Array<() => any> = [
		() => store.getRoles?.(guildId),
		() => store.getManyRoles?.(guildId),
		() => store.getRoleMap?.(guildId),
		() => store.getRolesForGuild?.(guildId),
	]
	for (const attempt of tries) {
		try {
			const roles = asList(attempt())
			if (roles.length > 0) return roles
		} catch {
			// The next method.
		}
	}
	return []
}

/** One role by id, from the guild's own record first and the store after it. */
export function roleById(guildId: string, guild: any, roleId: string): any {
	try {
		const direct = guild?.roles?.[roleId]
		if (direct) return direct
	} catch {
		// A guild with no map there.
	}
	let store: any = null
	try {
		store = (Stores as any).GuildRoleStore
	} catch {
		store = null
	}
	const tries: Array<() => any> = [
		() => store?.getRole?.(guildId, roleId),
		() => store?.getOne?.(guildId, roleId),
	]
	for (const attempt of tries) {
		try {
			const role = attempt()
			if (role) return role
		} catch {
			// The next method.
		}
	}
	// Last, a scan of whatever the store did answer with: his own roles have to resolve
	// even when the store has no single-role lookup.
	return storeRoles(guildId).find(role => String(role?.id ?? '') === String(roleId)) ?? null
}

/** The role ids on a member record, in the shapes this client keeps them. */
export function memberRoleIds(member: any): string[] {
	const roles = member?.roles
	if (Array.isArray(roles)) {
		return roles
			.map((entry: any) => (typeof entry === 'string' ? entry : String(entry?.id ?? '')))
			.filter((id: string) => id.length > 0)
	}
	if (roles && typeof roles === 'object') {
		try {
			if (typeof (roles as any).keys === 'function') {
				return Array.from((roles as any).keys()).map(String)
			}
		} catch {
			// Not a map.
		}
		return Object.keys(roles as any)
	}
	return []
}

/** The roles of a server: the guild's own first, the store after it, then his own. */
export function probeRoles(guildId: string, guild: any, member: any): any[] {
	const seen = new Set<string>()
	const out: any[] = []
	const add = (role: any) => {
		const id = String(role?.id ?? '')
		if (!id || seen.has(id)) return
		seen.add(id)
		out.push(role)
	}
	for (const role of guildRoles(guild)) add(role)
	for (const role of storeRoles(guildId)) add(role)
	for (const id of memberRoleIds(member)) {
		const role = roleById(guildId, guild, id)
		if (role) add(role)
	}
	return out
}

/**
 * The distinct colours a role carries in its colour sets.
 *
 * The legacy single `color` is not one of them: a role that has only that has no
 * gradient, and counting it would make the number say nothing. So the count is of the
 * colours a gradient could use, wherever this client keeps them.
 */
export function probeColours(role: any): string[] {
	const out: string[] = []
	const add = (value: any) => {
		if (value === null || value === undefined || value === '' || value === 0) return
		const text = String(value)
		if (!out.includes(text)) out.push(text)
	}
	const read = (holder: any, keys: string[]) => {
		if (!holder || typeof holder !== 'object') return
		for (const key of keys) {
			try {
				add(holder[key])
			} catch {
				// A getter that throws is one colour fewer.
			}
		}
	}
	try {
		read(role?.colors, ['primary_color', 'secondary_color', 'tertiary_color'])
		read(role?.colors, ['primaryColor', 'secondaryColor', 'tertiaryColor'])
		read(role?.colorStrings, ['primaryColor', 'secondaryColor', 'tertiaryColor'])
		read(role, ['primaryColor', 'secondaryColor', 'tertiaryColor'])
	} catch {
		// Nothing readable.
	}
	return out
}

/**
 * The members the guild record itself carries, in whichever shape this client keeps
 * them: a map, a collection, or a list.
 */
export function guildMembers(guild: any): any[] {
	const members = guild?.members
	if (!members) return []
	try {
		if (Array.isArray(members)) return members
		if (typeof members.values === 'function') return Array.from(members.values())
		if (typeof members === 'object') return Object.values(members)
	} catch {
		return []
	}
	return []
}

/** A member's own user id, whichever field this client puts it in. */
export function memberIdOf(member: any): string {
	const id = member?.userId ?? member?.user?.id ?? member?.id ?? ''
	return typeof id === 'string' ? id : ''
}

/** The highest role a member holds, by position. */
export function topRoleOf(guildId: string, guild: any, member: any): any {
	let best: any = null
	let bestPosition = -Infinity
	for (const roleId of memberRoleIds(member)) {
		const role = roleById(guildId, guild, roleId)
		if (!role) continue
		const position = typeof role.position === 'number' ? role.position : 0
		if (position > bestPosition) {
			bestPosition = position
			best = role
		}
	}
	return best
}

/**
 * The authors the stops map can be built for: his own member first, then whatever
 * members the guild record carries. Each one's colours are its top role's, or its
 * own when the role carries none.
 */
export function probeAuthors(
	guildId: string,
	guild: any,
	member: any,
	me: string,
): Array<{ id: string; colors: any }> {
	const authors: Array<{ id: string; colors: any }> = []
	const seen = new Set<string>()
	const add = (id: string, record: any) => {
		if (!id || seen.has(id)) return
		seen.add(id)
		const top = topRoleOf(guildId, guild, record)
		authors.push({ id, colors: top?.colorStrings ?? record?.colorStrings ?? null })
	}
	if (member) add(String(me ?? ''), member)
	for (const record of guildMembers(guild)) add(memberIdOf(record), record)
	return authors
}

/** Writes the server's roles, his own top role, and which roles carry more than one colour. */
export function roleProbe(): void {
	const started = Date.now()
	try {
		log('role probe: start')
		const guildId = probeGuildId()
		if (!guildId) {
			log('role probe: no server found; open a channel in the server and tap again')
			return
		}
		let guild: any = null
		try {
			guild = (Stores as any).GuildStore?.getGuild?.(guildId) ?? null
		} catch {
			guild = null
		}
		log(`role probe: server id=${guildId} name="${String(guild?.name ?? '(no name)')}"`)

		let me = ''
		try {
			me = String((Stores as any).UserStore?.getCurrentUser?.()?.id ?? '')
		} catch {
			me = ''
		}
		let member: any = null
		try {
			member = me ? ((Stores as any).GuildMemberStore?.getMember?.(guildId, me) ?? null) : null
		} catch {
			member = null
		}

		// Where the roles came from, so a build that keeps them somewhere else says so
		// instead of showing nothing.
		const fromGuild = guildRoles(guild).length
		const fromStore = storeRoles(guildId).length
		const hisIds = memberRoleIds(member)
		const roles = probeRoles(guildId, guild, member)
		log(
			`role probe: roles: guild ${fromGuild}, store ${fromStore}, his own ${hisIds.length}, total ${roles.length}`,
		)

		const many: string[] = []
		const written = Math.min(roles.length, 150)
		for (let index = 0; index < written; index += 1) {
			const role = roles[index]
			const id = String(role?.id ?? '?')
			const name = String(role?.name ?? '(no name)')
			log(`role ${index + 1} id=${id} name="${name}" ${probeFields(role)}`)
			if (probeColours(role).length > 1) many.push(`${name} (${id})`)
		}
		if (roles.length > written) {
			log(`role probe: ${roles.length - written} more roles not written`)
		}

		if (!member) {
			log(`role probe: his member record is not loaded in ${guildId}`)
		} else {
			// Every role id he holds, whether or not a role record was found for it: the
			// point is to see whether roles are reachable from a member at all.
			log(`role probe: his role ids: ${hisIds.length ? hisIds.join(', ') : 'none'}`)
			for (const roleId of hisIds.slice(0, 40)) {
				const role = roleById(guildId, guild, roleId)
				if (!role) {
					log(`his role id=${roleId} no role record`)
					continue
				}
				log(
					`his role id=${roleId} name="${String(role?.name ?? '(no name)')}" ${probeFields(role)}`,
				)
			}
			const top = hisIds
				.map(roleId => roleById(guildId, guild, roleId))
				.filter(Boolean)
				.sort((a: any, b: any) => Number(b?.position ?? 0) - Number(a?.position ?? 0))[0]
			log(
				`role probe: his top role id=${String(top?.id ?? '?')} name="${String(top?.name ?? '(none)')}"`,
			)
			log(`role probe: his member colours ${probeFields(member)}`)
		}
		// The same author-to-stops map Role Text Color pushes, through the jar's own
		// method: one entry per author whose top role carries more than one colour.
		const authors = probeAuthors(guildId, guild, member, me)
		for (const author of authors) {
			const stops = colourStops(author.colors)
			if (stops.length > 1) setAuthorStops(author.id, stops)
			else dropAuthorStops(author.id)
		}
		log(
			`role probe: stops for ${authors.length} ${authors.length === 1 ? 'author' : 'authors'}`,
		)
		for (const author of authors.slice(0, 10)) {
			const stops = colourStops(author.colors)
			log(`stops author id=${author.id} colours=${stops.length ? stops.join(' ') : 'none'}`)
		}
		pushStops()

		log(`role probe: roles with more than one colour: ${many.length ? many.join(', ') : 'none'}`)
		log(`role probe: done in ${Date.now() - started}ms`)
	} catch (error) {
		log(`role probe: failed: ${String((error as any)?.message ?? error)}`)
	}
}
