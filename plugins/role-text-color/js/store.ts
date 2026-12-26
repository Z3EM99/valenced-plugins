/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
/** One member whose messages keep Discord's own colour. */
export interface BlockedPerson {
	/** The Discord user id, so the block follows the person and not the name. */
	id: string
	/** The name to show in the list, kept so it reads right before Discord has them. */
	name: string
	/** The avatar hash Discord gave them, so their picture shows in the list. */
	avatar?: string
}

/** One server where role colours are left alone. */
export interface BlockedServer {
	/** The Discord server id. */
	id: string
	/** The server's name, kept so the list reads right before Discord has it. */
	name: string
	/** The icon hash Discord gave the server, so its picture shows in the list. */
	icon?: string
}

export interface Settings {
	enabled: boolean
	/** Members whose messages keep Discord's own colour, in every server. */
	blockedPeople: BlockedPerson[]
	/** Servers where no message takes a role colour. */
	blockedServers: BlockedServer[]
}

export const DEFAULTS: Settings = {
	enabled: true,
	blockedPeople: [],
	blockedServers: [],
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: any): void {
	storage = next
}

/** A list of members, with anything broken or doubled dropped. */
function peopleOf(stored: unknown): BlockedPerson[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const people: BlockedPerson[] = []
	for (const entry of stored) {
		const person = entry as Partial<BlockedPerson> | null
		const id = typeof person?.id === 'string' ? person.id.trim() : ''
		if (!id || seen.has(id)) continue
		seen.add(id)
		people.push({
			id,
			name:
				typeof person?.name === 'string' && person.name.trim()
					? person.name.trim()
					: 'Someone',
			avatar:
				typeof person?.avatar === 'string' && person.avatar.trim()
					? person.avatar.trim()
					: undefined,
		})
	}
	return people
}

/** A list of servers, with anything broken or doubled dropped. */
function serversOf(stored: unknown): BlockedServer[] {
	if (!Array.isArray(stored)) return []
	const seen = new Set<string>()
	const servers: BlockedServer[] = []
	for (const entry of stored) {
		const server = entry as Partial<BlockedServer> | null
		const id = typeof server?.id === 'string' ? server.id.trim() : ''
		if (!id || seen.has(id)) continue
		seen.add(id)
		servers.push({
			id,
			name:
				typeof server?.name === 'string' && server.name.trim()
					? server.name.trim()
					: 'A server',
			icon:
				typeof server?.icon === 'string' && server.icon.trim()
					? server.icon.trim()
					: undefined,
		})
	}
	return servers
}

export function settings(): Settings {
	const stored = (storage?.cache ?? {}) as Partial<Settings>
	return {
		enabled: stored.enabled !== false,
		blockedPeople: peopleOf(stored.blockedPeople),
		blockedServers: serversOf(stored.blockedServers),
	}
}

/**
 * Whether a message keeps Discord's own colour because its server, or its
 * author, is on the blacklist.
 */
export function isBlocked(
	settings: Settings,
	authorId: string | undefined,
	guildId: string | undefined,
): boolean {
	if (
		guildId &&
		settings.blockedServers.some(server => server.id === guildId)
	) {
		return true
	}
	return Boolean(
		authorId && settings.blockedPeople.some(person => person.id === authorId),
	)
}

/** Adds a member to the list, or replaces the entry already there. */
export function withBlockedPerson(
	list: BlockedPerson[],
	entry: BlockedPerson,
): BlockedPerson[] {
	const at = list.findIndex(item => item.id === entry.id)
	if (at === -1) return [...list, entry]
	const next = list.slice()
	next[at] = entry
	return next
}

/** Adds a server to the list, or replaces the entry already there. */
export function withBlockedServer(
	list: BlockedServer[],
	entry: BlockedServer,
): BlockedServer[] {
	const at = list.findIndex(item => item.id === entry.id)
	if (at === -1) return [...list, entry]
	const next = list.slice()
	next[at] = entry
	return next
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
