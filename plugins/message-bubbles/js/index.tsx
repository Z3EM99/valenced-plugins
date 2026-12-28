/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/*
 * Message Bubbles.
 *
 * The plugin adds one layer to a message: a rounded, see-through shape behind
 * the message's own text, with the avatar and the name left exactly where Discord
 * draws them. It owns the bubble's background, corner radius, transparency and
 * border, and it never writes a message's text colour - Role Text Color owns
 * that, and two plugins setting the same field would fight without saying so.
 */

import { bubbleStyle, decide } from './bubble'
import type { MessageFacts } from './bubble'
import { log, noteError, once } from './log'
import SettingsComponent from './settings'
import { React, Stores, View, filters, getModules } from './runtime'
import { bind, DEFAULTS, settings } from './store'

declare const plugin: any

/**
 * The components that draw a message's own content. The client has been seen
 * under more than one of these names across builds, so every name is tried and
 * the log says which one took. A missing name is not an error: the next one is
 * tried, and if none is found the log says so once.
 */
const CANDIDATES: { name: string; level: 'content' | 'row' }[] = [
	{ name: 'MessageContent', level: 'content' },
	{ name: 'MessageText', level: 'content' },
	{ name: 'MessageContentInner', level: 'content' },
	{ name: 'ChatMessage', level: 'row' },
	{ name: 'Message', level: 'row' },
]

/** Guards against a wrapper inside a wrapper, which would double the padding. */
let depth = 0
let drawn = 0
let skipped = 0
/** Whether a row-level component was found, which is what an inside avatar needs. */
let rowAvailable = false

interface GuildChannel {
	guildId?: string
	guild_id?: string
}

function currentUserId(): string | undefined {
	try {
		return Stores.UserStore?.getCurrentUser?.()?.id
	} catch {
		return undefined
	}
}

function guildOf(channelId: string | undefined): string | undefined {
	if (!channelId) return undefined
	try {
		const channel: GuildChannel | undefined =
			Stores.ChannelStore?.getChannel?.(channelId)
		return channel?.guildId ?? channel?.guild_id ?? undefined
	} catch {
		return undefined
	}
}

function hexOfInt(value: number | undefined | null): string | null {
	if (typeof value !== 'number' || value <= 0) return null
	return `#${value.toString(16).padStart(6, '0').toUpperCase()}`
}

/**
 * The colour of a person's top role, which is what their bubble takes in Role
 * mode. A DM has no roles, and neither has a member with no coloured role, so
 * both come back null and the fallback colour is used.
 */
function roleColourFor(
	guildId: string | undefined,
	userId: string | undefined,
): string | null {
	if (!guildId || !userId) return null
	try {
		const member =
			Stores.GuildMemberStore?.getMember?.(guildId, userId) ??
			Stores.GuildMemberStore?.getTrueMember?.(guildId, userId)
		const roles: string[] = Array.isArray(member?.roles) ? member.roles : []
		if (roles.length === 0) return null

		const roleMap =
			Stores.GuildRoleStore?.getRoles?.(guildId) ??
			Stores.GuildRoleStore?.getRoleMap?.(guildId)
		if (!roleMap) return null

		let best: { position: number; colour: string } | null = null
		for (const id of roles) {
			const role = roleMap[id]
			const colour = hexOfInt(role?.color ?? role?.colour)
			if (!colour) continue
			const position = Number(role?.position ?? 0)
			if (!best || position > best.position) best = { position, colour }
		}
		return best?.colour ?? null
	} catch {
		return null
	}
}

/** Reads a message's own facts out of whatever props a component was given. */
function factsOf(props: any): MessageFacts | null {
	const message = props?.message
	if (!message || typeof message !== 'object') return null
	const id = typeof message.id === 'string' ? message.id : undefined
	const authorId =
		typeof message.authorId === 'string'
			? message.authorId
			: typeof message.author?.id === 'string'
				? message.author.id
				: undefined
	if (!id || !authorId) return null
	const channelId =
		typeof message.channelId === 'string'
			? message.channelId
			: typeof message.channel_id === 'string'
				? message.channel_id
				: undefined
	const guildId =
		typeof message.guildId === 'string'
			? message.guildId
			: typeof message.guild_id === 'string'
				? message.guild_id
				: guildOf(channelId)
	return { id, authorId, channelId, guildId }
}

/** Builds the wrapper for one component, or null when it cannot be wrapped. */
function buildWrapper(component: any, label: string, level: 'content' | 'row'): any {
	if (typeof component !== 'function') return null
	if ((component as any).__messageBubblesWrapped) return null

	const Wrapped = function MessageBubblesWrapper(props: any) {
		let inner: any
		try {
			inner = React.createElement(component, props)
		} catch (error) {
			noteError('render', error)
			return null
		}

		const facts = factsOf(props)
		if (!facts) return inner

		const current = settings()

		const isMine = facts.authorId === currentUserId()
		let decision
		try {
			decision = decide(
				current,
				facts,
				{
					roleColour: isMine
						? null
						: roleColourFor(facts.guildId, facts.authorId),
				},
				isMine,
			)
		} catch (error) {
			noteError('decide', error)
			return inner
		}

		if (!decision.show || !decision.colour) {
			skipped++
			return inner
		}

		// The bubble goes round the message content for an avatar beside it, and
		// round the whole row for an avatar inside it. Only the outermost wrapper
		// draws, so a row bubble never ends up inside a content bubble.
		const wantsRow = current.avatar === 'inside' && rowAvailable
		if (wantsRow !== (level === 'row')) return inner
		if (depth > 0) return inner

		depth++
		try {
			drawn++
			once(
				`first ${label}`,
				`${label} drew the first bubble: ${decision.colour} (${current.mode}), radius ${current.radius}`,
			)
			if (drawn % 50 === 0) log(`bubbles drawn: ${drawn}, skipped: ${skipped}`)
			return React.createElement(
				View,
				{ style: bubbleStyle(current, decision.colour) },
				inner,
			)
		} catch (error) {
			noteError('bubble', error)
			return inner
		} finally {
			depth--
		}
	}

	;(Wrapped as any).__messageBubblesWrapped = true
	return Wrapped
}

/** Swaps a module's component for the wrapping one and returns the way back. */
function replaceExport(mod: any, key: string, replacement: any): () => void {
	const had = Object.prototype.hasOwnProperty.call(mod, key)
	const before = mod[key]
	mod[key] = replacement
	return () => {
		if (had) mod[key] = before
		else delete mod[key]
	}
}

function patchRenderers(cleanup: (fn: () => void) => void): void {
	let attached = 0

	for (const candidate of CANDIDATES) {
		const name = candidate.name
		try {
			const filter =
				filters.withName?.(name) ?? ((m: any) => m?.default?.name === name)
			const found = getModules(filter)
			if (!found || found.length === 0) {
				once(`missing ${name}`, `no module named ${name}`)
				continue
			}
			for (const mod of found) {
				const wrapped = buildWrapper(mod?.default, name, candidate.level)
				if (!wrapped) continue
				cleanup(replaceExport(mod, 'default', wrapped))
				attached++
				if (candidate.level === 'row') rowAvailable = true
				log(`bubble layer attached to ${name} (${candidate.level})`)
			}
		} catch (error) {
			noteError(`find ${name}`, error)
		}
	}

	if (attached === 0) {
		log('no message component was found, so no bubble is drawn yet')
	} else if (!rowAvailable) {
		log('no row component was found, so an inside avatar still draws the bubble round the text')
	}
}

export default plugin({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }: any) {
		bind(jsonStorage)
		log('Message Bubbles 1.0.1 started')

		cleanup(() => {
			bind(null)
			drawn = 0
			skipped = 0
			depth = 0
			rowAvailable = false
		})

		patchRenderers(cleanup)
	},
	SettingsComponent,
})
