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
 *
 * It finds its way in the way Transparent Chat and Custom Text Color do on his
 * phone: the chat screen is a memoised component whose inner component is named
 * ChatView, and what that component renders is walked and dressed. The message
 * list hands each row to a renderItem, so that function is wrapped too - a row
 * only exists once the list calls it, which is why walking the tree alone finds
 * no messages.
 */

import { bubbleStyle, decide } from './bubble'
import type { MessageFacts } from './bubble'
import { log, noteError, once } from './log'
import SettingsComponent from './settings'
import {
	FilterScopes,
	React,
	Stores,
	View,
	after,
	createFilterGenerator,
	getModules,
	missingRuntime,
	real,
	instead,
	isValidElement,
} from './runtime'
import { bind, DEFAULTS, settings } from './store'

declare const plugin: any

let chatPatched = false
let depth = 0
let drawn = 0
let skipped = 0
/** renderItem functions already wrapped, so a re-render cannot wrap one twice. */
const wrappedItems = new WeakSet<object>()
/** Element types already named in the log. */
const named = new Set<string>()

interface GuildChannel {
	guildId?: string
	guild_id?: string
}

/* --------------------------------------------------------------- finding --- */

/**
 * Finds a module whose default export is a memoised component with that name,
 * which is how the chat screen is exported. The same shape Transparent Chat uses
 * on his phone today.
 */
function withNamedDefault(name: string): any {
	try {
		const filter = createFilterGenerator(
			([wanted]: any[], _id: string, exports: any) => {
				const type = exports?.default?.type
				if (typeof type !== 'function') return false
				return type.displayName === wanted || type.name === wanted
			},
			([wanted]: any[]) => `com.z3em99.message-bubbles.default(${wanted})`,
			FilterScopes?.Initialized,
		)
		return filter(name)
	} catch (error) {
		noteError('filter', error)
		return null
	}
}

/**
 * Runs a handler for every module a filter matches. Both ways of getting them are
 * tried: the callback, and the list the call returns, because a client that does
 * not fire the callback still answers with the list.
 */
function attach(filter: any, handler: (module: any) => void): void {
	if (!filter) return
	let seen = 0
	try {
		const result = getModules(filter, (module: any) => {
			seen++
			handler(module)
		})
		if (Array.isArray(result)) {
			for (const module of result) {
				seen++
				handler(module)
			}
		}
	} catch (error) {
		noteError('getModules', error)
	}
	if (seen === 0) once('none ChatView', 'the chat screen was not found yet')
}

/* --------------------------------------------------------------- message --- */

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

/** The colour of a person's top role, or null when they have none with a colour. */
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

function nameOf(type: any): string {
	if (typeof type === 'function') return type.displayName ?? type.name ?? 'anonymous'
	if (type && typeof type === 'object') {
		const inner = type.displayName ?? type.render?.name ?? type.type?.name
		if (inner) return String(inner)
	}
	return typeof type === 'string' ? type : 'unknown'
}

/** Puts one element inside a bubble, when the settings say it takes one. */
function bubbleFor(element: any, facts: MessageFacts): any {
	const current = settings()
	const isMine = facts.authorId === currentUserId()
	const decision = decide(
		current,
		facts,
		{ roleColour: isMine ? null : roleColourFor(facts.guildId, facts.authorId) },
		isMine,
	)

	if (!decision.show || !decision.colour) {
		skipped++
		return element
	}
	if (depth > 0) return element

	depth++
	try {
		drawn++
		const label = nameOf(element?.type)
		if (!named.has(label)) {
			named.add(label)
			log(`bubble drawn round ${label}`)
		}
		once(
			'first bubble',
			`first bubble: ${decision.colour} (${current.mode}), radius ${current.radius}, ${current.width}`,
		)
		if (drawn % 50 === 0) log(`bubbles drawn: ${drawn}, skipped: ${skipped}`)
		return React.createElement(
			View,
			{ style: bubbleStyle(current, decision.colour) },
			element,
		)
	} catch (error) {
		noteError('bubble', error)
		return element
	} finally {
		depth--
	}
}

interface WalkResult {
	node: any
	/** True when a bubble was already put round something inside this subtree. */
	wrapped: boolean
}

/**
 * Walks what the chat screen rendered and puts a bubble in the right place: round
 * the deepest element that carries a message for an avatar beside it, and round
 * the outermost one for an avatar inside it.
 */
function walk(node: any, inside: boolean): WalkResult {
	if (Array.isArray(node)) {
		let changed = false
		let wrapped = false
		const next = node.map(child => {
			const result = walk(child, inside)
			if (result.node !== child) changed = true
			if (result.wrapped) wrapped = true
			return result.node
		})
		return { node: changed ? next : node, wrapped }
	}

	if (!isValidElement?.(node)) return { node, wrapped: false }

	const element = node as any
	const props = element.props

	// An avatar inside the bubble means the whole row goes in it, so the outermost
	// element that carries a message is the one to dress.
	if (inside) {
		const facts = factsOf(props)
		if (facts) return { node: bubbleFor(element, facts), wrapped: true }
	}

	const children = props?.children
	let out = element
	let wrapped = false

	if (children !== undefined) {
		const result = walk(children, inside)
		wrapped = result.wrapped
		if (result.node !== children) {
			try {
				out = React.cloneElement(element, { ...props }, result.node)
			} catch (error) {
				noteError('clone', error)
				out = element
			}
		}
	}

	if (wrapped) return { node: out, wrapped: true }

	// An avatar beside the bubble means only the message's own content is dressed,
	// which is the deepest element carrying a message.
	const facts = factsOf(props)
	if (facts) return { node: bubbleFor(out, facts), wrapped: true }

	return { node: out, wrapped: false }
}

/** Wraps a renderItem so every row the list draws passes through the walk. */
function wrapRenderItem(renderItem: any): any {
	if (typeof renderItem !== 'function') return renderItem
	if (wrappedItems.has(renderItem)) return renderItem

	const wrapped = function (info: any, ...rest: any[]) {
		const element = renderItem.call(this, info, ...rest)
		try {
			return walk(element, settings().avatar === 'inside').node
		} catch (error) {
			noteError('row', error)
			return element
		}
	}

	wrappedItems.add(wrapped)
	;(wrapped as any).__messageBubblesWrapped = true
	return wrapped
}

/** Finds the list's renderItem in the chat screen's tree and wraps it. */
function dressList(node: any, state: { found: boolean }): any {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = dressList(child, state)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement?.(node)) return node

	const element = node as any
	const props = element.props
	if (!props) return node

	let nextProps: any = null
	if (typeof props.renderItem === 'function') {
		const wrapped = wrapRenderItem(props.renderItem)
		if (wrapped !== props.renderItem) {
			nextProps = { ...props, renderItem: wrapped }
			if (!state.found) {
				state.found = true
				log('the message list hands its rows through renderItem, which is now wrapped')
			}
		}
	}

	const children = props.children
	const nextChildren = children === undefined ? children : dressList(children, state)
	if (nextChildren !== children) {
		nextProps = { ...(nextProps ?? props), children: nextChildren }
	}

	if (!nextProps) return node
	try {
		return React.cloneElement(element, nextProps, nextProps.children)
	} catch (error) {
		noteError('clone list', error)
		return node
	}
}

let reportedShape = false

/** Names the elements in a tree, for the log, so a log says what the chat holds. */
function describe(node: any, out: string[], depth = 0): void {
	if (out.length >= 12 || depth > 6) return
	if (Array.isArray(node)) {
		for (const child of node) describe(child, out, depth)
		return
	}
	if (!isValidElement?.(node)) return
	const element = node as any
	out.push(nameOf(element.type))
	describe(element.props?.children, out, depth + 1)
}

/** Counts what the chat tree holds that a bubble could hang on. */
function inspect(node: any, counts: { elements: number; messages: number; lists: number }, depth = 0): void {
	if (depth > 12) return
	if (Array.isArray(node)) {
		for (const child of node) inspect(child, counts, depth)
		return
	}
	if (!isValidElement?.(node)) return
	const element = node as any
	counts.elements++
	const props = element.props
	if (factsOf(props)) counts.messages++
	if (props && typeof props.renderItem === 'function') counts.lists++
	inspect(props?.children, counts, depth + 1)
}

/** Dresses one render of the chat screen. */
function dressChat(tree: any): any {
	const state = { found: false }
	const withList = dressList(tree, state)

	if (!reportedShape) {
		reportedShape = true
		try {
			const names: string[] = []
			describe(withList, names)
			const counts = { elements: 0, messages: 0, lists: 0 }
			inspect(withList, counts)
			log(
				`chat tree: ${counts.elements} elements, ${counts.messages} carrying a message, ${counts.lists} with renderItem`,
			)
			log(`chat tree names: ${names.join(' > ')}`)
		} catch (error) {
			noteError('inspect', error)
		}
	}

	try {
		return walk(withList, settings().avatar === 'inside').node
	} catch (error) {
		noteError('walk', error)
		return withList
	}
}


/* --------------------------------------------------------- element hook --- */

/** Messages already dressed in this tick, so one message cannot get two bubbles. */
const dressedThisTick = new Set<string>()
let clearScheduled = false

function markDressed(id: string): boolean {
	if (dressedThisTick.has(id)) return false
	dressedThisTick.add(id)
	if (!clearScheduled) {
		clearScheduled = true
		try {
			setTimeout(() => {
				dressedThisTick.clear()
				clearScheduled = false
			}, 0)
		} catch {
			// No timers to clear on: keep the set small rather than let it grow.
			clearScheduled = false
			if (dressedThisTick.size > 500) dressedThisTick.clear()
		}
	}
	return true
}

/**
 * Dresses one element as it is created. This is the route that does not depend on
 * knowing a component's name: every element in the app passes through the JSX
 * runtime or React.createElement, so a message element is caught wherever it is
 * rendered, the list's rows included.
 */
function dressElement(element: any): any {
	if (!element || typeof element !== 'object') return element
	const props = element.props
	if (!props || typeof props !== 'object') return element
	if (props.__messageBubbles) return element

	// Named once per component, so a log says which element carried a message even
	// when that message could not be read.
	const label = nameOf(element.type)
	once(`saw ${label}`, `an element carried a message: ${label}`)

	const facts = factsOf(props)
	if (!facts) {
		once(`unreadable ${label}`, `the message on ${label} had no id or author, so it was left alone`)
		return element
	}

	// An inside avatar is drawn by the chat walk, which can see the whole row.
	if (settings().avatar === 'inside') return element
	if (!markDressed(facts.id ?? '')) return element

	try {
		return bubbleFor(element, facts)
	} catch (error) {
		noteError('element', error)
		return element
	}
}

function installElementHooks(cleanup: (fn: () => void) => void): void {
	const runtime = real(['react', 'ReactJSXRuntime'])
	const react = real(['react', 'React'])
	const patch = real(['patcher', 'after'])

	if (typeof patch !== 'function') {
		log('the patcher is not there, so no element hook was attached')
		return
	}

	const hook = (element: any) => {
		try {
			return dressElement(element)
		} catch (error) {
			noteError('element hook', error)
			return element
		}
	}

	for (const key of ['jsx', 'jsxs', 'jsxDEV']) {
		try {
			if (typeof runtime?.[key] !== 'function') continue
			cleanup(patch(runtime, key, hook))
			log(`element hook attached to the JSX runtime (${key})`)
		} catch (error) {
			noteError(`hook ${key}`, error)
		}
	}

	try {
		if (typeof react?.createElement !== 'function') {
			log('createElement is not there, so only the JSX runtime is hooked')
			return
		}
		cleanup(patch(react, 'createElement', hook))
		log('element hook attached to createElement')
	} catch (error) {
		noteError('hook createElement', error)
	}
}

/* ----------------------------------------------------------------- start --- */

export default plugin({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }: any) {
		bind(jsonStorage)
		log('Message Bubbles 1.0.5 started')

		try {
			const missing = missingRuntime()
			log(
				missing.length > 0
					? `runtime missing: ${missing.join(', ')}`
					: 'runtime complete: react, views, finders, patcher and stores all resolved',
			)
		} catch (error) {
			noteError('runtime check', error)
		}

		cleanup(() => {
			bind(null)
			chatPatched = false
			depth = 0
			drawn = 0
			skipped = 0
			named.clear()
		})

		installElementHooks(cleanup)

		attach(withNamedDefault('ChatView'), (exports: any) => {
			if (chatPatched) return
			const chat = exports?.default ?? exports
			if (typeof chat?.type !== 'function') return
			chatPatched = true

			try {
				cleanup(
					instead(chat, 'type', function (this: unknown, args: any[], original: any) {
						const tree = Reflect.apply(original, this, args)
						try {
							return dressChat(tree)
						} catch (error) {
							noteError('chat', error)
							return tree
						}
					}),
				)
				log('chat screen found, watching the messages it draws')
			} catch (error) {
				chatPatched = false
				noteError('patch chat', error)
			}
		})
	},
	SettingsComponent,
})
