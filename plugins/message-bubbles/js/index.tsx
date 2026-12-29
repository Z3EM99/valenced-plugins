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

let listPatched = false
let listRenders = 0
let rowsSeen = 0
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
 * Finds a module whose default export is a component with that name, whether it
 * is a plain function or wrapped in memo, which is how the message list ships.
 */
function withComponentNamed(name: string): any {
	try {
		const filter = createFilterGenerator(
			([wanted]: any[], _id: string, exports: any) => {
				const candidate = exports?.default ?? exports
				if (candidate == null) return false
				const component =
					typeof candidate === 'function' ? candidate : candidate.type
				if (typeof component !== 'function') return false
				return (
					component.displayName === wanted || component.name === wanted
				)
			},
			([wanted]: any[]) => `com.z3em99.message-bubbles.component(${wanted})`,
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

/**
 * Whether a value really is a Discord message.
 *
 * `message` is a very common prop name in this client - coachmark text, a card's
 * body, an icon's label - so a prop that merely exists is not a message. A real
 * one has an id, an author with an id, and a channel.
 */
function isMessage(value: any): boolean {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false

	const id = value.id
	if (typeof id !== 'string' && typeof id !== 'number') return false

	const author = value.author
	const authorId =
		author && typeof author === 'object' ? author.id : undefined
	const fallbackAuthorId = value.authorId
	const hasAuthor =
		(typeof authorId === 'string' || typeof authorId === 'number') ||
		(typeof fallbackAuthorId === 'string' || typeof fallbackAuthorId === 'number')
	if (!hasAuthor) return false

	const channelId = value.channelId ?? value.channel_id
	return typeof channelId === 'string' && channelId.length > 0
}

/**
 * Surfaces that are never dressed, whatever they carry. A menu, a sheet or a
 * popup can hold a message object - the long press action sheet does - and a
 * bubble round it is wrong.
 */
const NEVER_DRESS = /ActionSheet|Popup|Menu|Overlay|Modal|Coachmark|Tooltip|Sheet/i

/** The first prop whose value really is a message, whatever the prop is called. */
function findMessage(props: any): { prop: string; message: any } | null {
	if (!props || typeof props !== 'object') return null
	let keys: string[] = []
	try {
		keys = Object.keys(props)
	} catch {
		return null
	}
	for (const prop of keys) {
		if (prop === 'children' || prop === 'style') continue
		const value = (props as any)[prop]
		if (isMessage(value)) return { prop, message: value }
	}
	return null
}

/** A message's facts, or null when this prop is not a message at all. */
function factsOf(props: any): MessageFacts | null {
	const found = findMessage(props)
	if (!found) return null
	const message = found.message

	const channelId =
		typeof message.channelId === 'string' ? message.channelId : message.channel_id
	const authorId =
		typeof message.author?.id === 'string'
			? message.author.id
			: typeof message.authorId === 'string'
				? message.authorId
				: String(message.author?.id ?? message.authorId)
	const guildId =
		typeof message.guildId === 'string'
			? message.guildId
			: typeof message.guild_id === 'string'
				? message.guild_id
				: guildOf(channelId)

	return { id: String(message.id), authorId, channelId, guildId }
}

function nameOf(type: any): string {
	if (typeof type === 'function') return type.displayName ?? type.name ?? 'anonymous'
	if (type && typeof type === 'object') {
		const inner = type.displayName ?? type.render?.name ?? type.type?.name
		if (inner) return String(inner)
	}
	return typeof type === 'string' ? type : 'unknown'
}

/**
 * Puts a bubble on one element, when the settings say it takes one.
 *
 * The bubble is added to the element's own style rather than wrapped around it.
 * A wrapper view would be a new node between the message and its parent: it
 * changes the element's identity between renders, so a press that starts on one
 * render finishes on another, and double tap and long press stop working. Merging
 * the style keeps the same component, the same props and every press handler
 * untouched, and nothing new can take the touch.
 */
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

		const style = bubbleStyle(current, decision.colour)
		const props = element.props ?? {}
		const merged = Array.isArray(props.style)
			? [...props.style, style]
			: props.style
				? [props.style, style]
				: [style]

		return React.cloneElement(element, { ...props, style: merged, __messageBubbles: true })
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
const IN_MESSAGES = /MessagesConnected|MessageList|ChatList|MessageRowWrapper/i

/** One line per row component found inside the messages list, with its props. */
let rowPropsLines = 0
const rowPropsSeen = new Set<string>()

function noteRowProps(label: string, props: any): void {
	if (rowPropsLines >= 2 || rowPropsSeen.has(label)) return
	rowPropsSeen.add(label)
	rowPropsLines++
	let keys: string[] = []
	try {
		keys = Object.keys(props).slice(0, 18)
	} catch {
		keys = []
	}
	log(`row ${label} props: ${keys.join(', ') || 'none'}`)
}

function walk(node: any, inside: boolean, inList = false): WalkResult {
	if (Array.isArray(node)) {
		let changed = false
		let wrapped = false
		const next = node.map(child => {
			const result = walk(child, inside, inList)
			if (result.node !== child) changed = true
			if (result.wrapped) wrapped = true
			return result.node
		})
		return { node: changed ? next : node, wrapped }
	}

	if (!isValidElement?.(node)) return { node, wrapped: false }

	const element = node as any
	const props = element.props
	const label = nameOf(element.type)

	if (NEVER_DRESS.test(label)) return { node, wrapped: false }

	const nowInList = inList || IN_MESSAGES.test(label)
	if (nowInList && element.key != null) noteRowProps(label, props)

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
		const result = walk(children, inside, nowInList)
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
/** Dresses one render of the chat screen. */
function dressChat(tree: any): any {
	const state = { found: false }
	const withList = dressList(tree, state)

	scheduleInterceptionReport()

	try {
		return walk(withList, settings().avatar === 'inside', true).node
	} catch (error) {
		noteError('walk', error)
		return withList
	}
}


/* --------------------------------------------------------- element hook --- */

/** How many elements the hooks have intercepted, and the distinct types since the chat. */
let intercepted = 0
const interceptedTypes = new Map<string, string>()
const messageShaped: string[] = []
let reportedInterception = false

/** A prop name that looks like it carries a message. */
const MESSAGE_SHAPED = /^(message|msg|messageId|item|record)$/i

function noteIntercepted(element: any): void {
	intercepted++

	let keys: string[] = []
	try {
		keys = Object.keys(element?.props ?? {}).slice(0, 4)
	} catch {
		keys = []
	}

	// Whole session, not reset at the chat: has any element ever carried a message?
	const carrying = keys.find(key => MESSAGE_SHAPED.test(key))
	if (carrying && messageShaped.length < 3) {
		const line = `${nameOf(element?.type)}:${carrying}`
		if (!messageShaped.includes(line)) messageShaped.push(line)
	}

	if (interceptedTypes.size >= 40) return
	const label = nameOf(element?.type)
	if (interceptedTypes.has(label)) return

	const kind = typeof element?.type === 'string' ? 'host' : 'js'
	interceptedTypes.set(label, `${label}[${kind}](${keys.join(',')})`)
}

/**
 * Starts recording from the moment the chat is detected, and reports five seconds
 * later: the first forty distinct types in two lines, whether any element in the
 * session carried a message-shaped prop, and the count.
 */
function scheduleInterceptionReport(): void {
	if (reportedInterception) return
	reportedInterception = true
	intercepted = 0
	interceptedTypes.clear()

	const trim = (text: string): string =>
		text.length > 700 ? `${text.slice(0, 700)}...` : text

	try {
		setTimeout(() => {
			try {
				const all = Array.from(interceptedTypes.values())
				const first = all.slice(0, 20).join(' | ')
				const second = all.slice(20, 40).join(' | ')
				log(`chat types 1-20: ${trim(first) || 'none'}`)
				if (second) log(`chat types 21-40: ${trim(second)}`)
				log(
					messageShaped.length > 0
						? `message-shaped props seen: ${messageShaped.join(', ')}`
						: 'message-shaped props seen: none',
				)
				log(`elements seen since chat: ${intercepted}`)
			} catch (error) {
				noteError('interception report', error)
			}
		}, 5000)
	} catch {
		// No timers: the count is lost rather than the plugin broken.
	}
}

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
/** The probe: which keyed list elements repeat, and what props they carry. */
let probeLines = 0
let rejected = 0
const keyedCounts = new Map<string, number>()
const probed = new Set<string>()
const candidates = new Set<string>()

/**
 * A message row is one of many elements in a list, so it carries a key and its
 * type repeats. This names at most three such types and their props, which is how
 * a log says where the message object arrives without guessing a component name.
 */
function probeKeyed(element: any, label: string, props: any): void {
	if (probeLines >= 3 || probed.has(label)) return
	if (element?.key == null) return

	const count = (keyedCounts.get(label) ?? 0) + 1
	keyedCounts.set(label, count)
	if (count < 6) return

	probed.add(label)
	probeLines++
	let keys: string[] = []
	try {
		keys = Object.keys(props).slice(0, 16)
	} catch {
		keys = []
	}
	log(`list element ${label} (x${count}): props ${keys.join(', ') || 'none'}`)
}

/** Whether an element is a virtualised list: it draws its rows through renderItem. */
function isListElement(props: any): boolean {
	if (!props || typeof props !== 'object') return false
	if (typeof props.renderItem !== 'function') return false
	return (
		Array.isArray(props.data) ||
		typeof props.getItem === 'function' ||
		typeof props.getItemLayout === 'function' ||
		typeof props.keyExtractor === 'function'
	)
}

const wrappedLists = new WeakSet<object>()
const listLines = new Set<string>()

/** Wraps a list's renderItem so every row it returns goes through the dresser. */
function wrapRenderItemFor(renderItem: any): any {
	if (typeof renderItem !== 'function') return renderItem
	if (wrappedLists.has(renderItem)) return renderItem

	const wrapped = function (this: any, info: any, ...rest: any[]) {
		const row = renderItem.call(this, info, ...rest)

		// Three rows per list, no more: their prop names are what says whether the
		// message arrives as item, message or an id the row reads from a store.
		try {
			const seen = ((wrapped as any).__messageBubblesRows ?? 0) as number
			if (seen < 3) {
				;(wrapped as any).__messageBubblesRows = seen + 1
				const label = nameOf(row?.type)
				let keys: string[] = []
				try {
					keys = Object.keys(row?.props ?? {}).slice(0, 16)
				} catch {
					keys = []
				}
				const itemKind =
					info && typeof info === 'object' && 'item' in info
						? ` (item: ${info.item === null ? 'null' : typeof info.item})`
						: ''
				log(`row from list ${label}: props ${keys.join(', ') || 'none'}${itemKind}`)
			}
		} catch {
			// A row that cannot be described must still be drawn.
		}

		try {
			return walk(row, settings().avatar === 'inside', true).node
		} catch (error) {
			noteError('row', error)
			return row
		}
	}
	wrappedLists.add(wrapped)
	;(wrapped as any).__messageBubblesRow = true
	return wrapped
}

function dressElement(element: any): any {
	if (!element || typeof element !== 'object') return element
	const props = element.props
	if (!props || typeof props !== 'object') return element
	if (props.__messageBubbles) return element

	const label = nameOf(element.type)
	if (NEVER_DRESS.test(label)) return element

	// A virtualised list draws its rows later, outside any tree that can be walked,
	// so its renderItem is what gets wrapped. No component name needed.
	if (isListElement(props)) {
		const wrapped = wrapRenderItemFor(props.renderItem)
		if (wrapped !== props.renderItem) {
			const key = label
			if (!listLines.has(key) && listLines.size < 4) {
				listLines.add(key)
				const count = Array.isArray(props.data) ? props.data.length : 'unknown'
				log(`list hooked: ${label} with ${count} items`)
			}
			try {
				return React.cloneElement(element, { ...props, renderItem: wrapped })
			} catch (error) {
				noteError('list clone', error)
				return element
			}
		}
		return element
	}

	if (/MessagesRenderer/i.test(label)) {
		const key = `renderer ${label}`
		if (!listLines.has(key) && listLines.size < 6) {
			listLines.add(key)
			let names: string[] = []
			try {
				names = Object.keys(props).slice(0, 18)
			} catch {
				names = []
			}
			log(`messages renderer props: ${names.join(', ') || 'none'}`)
		}
	}

	const found = findMessage(props)
	if (!found) return element

	// A row repeats in a list, so it carries a key. A popup that happens to hold a
	// message does not.
	if (element.key == null) return element

	// An inside avatar is drawn by the chat walk, which can see the whole row.
	if (settings().avatar === 'inside') return element

	const facts = factsOf(props)
	if (!facts) return element
	if (!markDressed(facts.id)) return element

	if (!candidates.has(label) && candidates.size < 3) {
		candidates.add(label)
		log(`row candidate ${label}: message under prop ${found.prop}`)
	}

	try {
		return bubbleFor(element, facts)
	} catch (error) {
		noteError('element', error)
		return element
	}
}

/** Swaps a module's export for another and returns the way back. */
function replaceExport(mod: any, key: string, replacement: any): () => void {
	const had = Object.prototype.hasOwnProperty.call(mod, key)
	const before = mod[key]
	mod[key] = replacement
	return () => {
		if (had) mod[key] = before
		else delete mod[key]
	}
}

/**
 * Runs one patch and never lets it take the rest of start with it: a missing
 * patcher method is logged by name and skipped.
 */
function attemptPatch(
	label: string,
	cleanup: (fn: () => void) => void,
	run: () => any,
): boolean {
	try {
		const undo = run()
		if (typeof undo === 'function') cleanup(undo)
		return true
	} catch (error) {
		noteError(label, error)
		return false
	}
}

function installElementHooks(cleanup: (fn: () => void) => void): void {
	const runtime = real(['react', 'ReactJSXRuntime'])
	const react = real(['react', 'React'])
	const patcher = real(['patcher'])
	const patch = patcher?.after

	try {
		const names = patcher ? Object.keys(patcher) : []
		log(`patcher methods: ${names.join(', ') || 'none'}`)
		log(
			`react source: valenced.react.React is ${typeof react}, jsx runtime is ${typeof runtime?.jsx}`,
		)
	} catch {
		log('patcher methods: could not be read')
	}

	if (typeof patch !== 'function') {
		log('the patcher has no after(), so no element hook was attached')
		return
	}

	const hook = (element: any) => {
		try {
			noteIntercepted(element)
			return dressElement(element)
		} catch (error) {
			noteError('element hook', error)
			return element
		}
	}

	for (const key of ['jsx', 'jsxs', 'jsxDEV']) {
		if (typeof runtime?.[key] !== 'function') continue
		const ok = attemptPatch(`hook ${key}`, cleanup, () => patch(runtime, key, hook))
		if (ok) log(`element hook attached to the JSX runtime (${key})`)
	}

	if (typeof react?.createElement !== 'function') {
		log('createElement is not there, so only the JSX runtime is hooked')
		return
	}
	if (attemptPatch('hook createElement', cleanup, () => patch(react, 'createElement', hook))) {
		log('element hook attached to createElement')
	}
}


/* --------------------------------------------------------------- research --- */

/** One pass over the client for anything bubble-like, at most six log lines. */
function research(cleanup: (fn: () => void) => void): void {
	const lines: string[] = []
	const say = (line: string): void => {
		if (lines.length >= 6) return
		lines.push(line)
		log(line)
	}

	const names = (module: any): string => {
		try {
			return Object.keys(module ?? {})
				.slice(0, 8)
				.join(',')
		} catch {
			return 'unknown'
		}
	}

	const scan = (needle: string): any => {
		try {
			const filter = createFilterGenerator(
				([wanted]: any[], _id: string, exports: any) => {
					try {
						const keys = Object.keys(exports ?? {})
						if (keys.length === 0 || keys.length > 400) return false
						return keys.some(key => key.toLowerCase().includes(wanted))
					} catch {
						return false
					}
				},
				([wanted]: any[]) => `com.z3em99.message-bubbles.scan(${wanted})`,
				FilterScopes?.Initialized,
			)
			return filter(needle)
		} catch (error) {
			noteError('scan filter', error)
			return null
		}
	}

	try {
		setTimeout(() => {
			try {
				// 1. The stores, which is where an experiment or a flag would live.
				let storeKeys: string[] = []
				try {
					storeKeys = Object.keys(Stores ?? {})
				} catch {
					storeKeys = []
				}
				const interesting = storeKeys
					.filter(key => /experiment|feature|bubble|appearance|theme/i.test(key))
					.slice(0, 10)
				say(`stores of interest: ${interesting.join(', ') || 'none'}`)

				// 2. Anything exported under a bubble-like name.
				let bubbleHits = 0
				attach(scan('bubble'), (module: any) => {
					if (bubbleHits >= 4) return
					bubbleHits++
					say(`bubble export: ${names(module)}`)
				})
				if (bubbleHits === 0) say('bubble export: none found')

				// 3. Who owns roleStyle and officialMessageStyle.
				for (const key of ['roleStyle', 'officialMessageStyle']) {
					let found = false
					attach(
						filters?.withProps?.(key) ?? null,
						(module: any) => {
							if (found) return
							found = true
							say(`${key} owner: ${names(module)}`)
						},
					)
					if (!found) say(`${key} owner: not found by that prop`)
				}

				// 4. The experiment getters themselves.
				let getter = false
				attach(
					filters?.withProps?.('getExperimentBucket') ?? null,
					(module: any) => {
						if (getter) return
						getter = true
						say(`experiments: ${names(module)}`)
					},
				)
				if (!getter) say('experiments: no getExperimentBucket module')
			} catch (error) {
				noteError('research', error)
			}
		}, 3000)
	} catch {
		// No timers: research is skipped rather than the plugin broken.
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
		log('Message Bubbles 1.0.18 started')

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
			listPatched = false
			listRenders = 0
			rowsSeen = 0
			depth = 0
			drawn = 0
			skipped = 0
			named.clear()
			rejected = 0
			intercepted = 0
			interceptedTypes.clear()
			messageShaped.length = 0
			reportedInterception = false
			probeLines = 0
			keyedCounts.clear()
			probed.clear()
			candidates.clear()
		})

		installElementHooks(cleanup)
		research(cleanup)

		attach(withComponentNamed('MessagesConnected'), (exports: any) => {
			if (listPatched) return
			const candidate = exports?.default ?? exports
			if (candidate == null) return

			const component =
				typeof candidate === 'function' ? candidate : candidate.type
			if (typeof component !== 'function') return

			const hook = function (this: unknown, args: any[], original: any) {
				const tree = Reflect.apply(original, this, args)
				try {
					return dressChat(tree)
				} catch (error) {
					noteError('list', error)
					return tree
				}
			}

			const patched =
				typeof candidate === 'function'
					? attemptPatch('patch list', cleanup, () => {
							// A plain function component has no body to patch, so the module's
							// export becomes a stable wrapper that draws what it rendered.
							const wrapped = function MessagesConnectedBubbles(props: any) {
								return hook.call(undefined, [props], component)
							}
							;(wrapped as any).displayName = component.displayName ?? component.name
							return replaceExport(exports, 'default', wrapped)
						})
					: attemptPatch('patch list', cleanup, () => instead(candidate, 'type', hook as any))

			if (patched) {
				listPatched = true
				log('messages list found, watching the rows it draws')
			} else {
				log('the messages list was found but could not be patched')
			}
		})

		if (!listPatched) {
			once('no list yet', 'the messages list was not there at start, waiting for it')
		}
	},
	SettingsComponent,
})
