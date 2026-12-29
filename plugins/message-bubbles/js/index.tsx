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
	after,
	createFilterGenerator,
	getModules,
	missingRuntime,
	real,
	instead,
	isValidElement,
} from './runtime'
import { stopRowHook, syncRowHook } from './hook'
import { clearStyle, currentMeId, logColours, logMeId, logMineMode, pushStyle, retryMeId } from './native'
import { bind, DEFAULTS, settings } from './store'

declare const plugin: any

let listPatched = false
let depth = 0
/** renderItem functions already wrapped, so a re-render cannot wrap one twice. */
const wrappedItems = new WeakSet<object>()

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

	if (!decision.show || !decision.colour) return element
	if (depth > 0) return element

	depth++
	try {
		once(
			'first bubble',
			`first bubble: ${decision.colour} (${current.mode}), radius ${current.radius}, ${current.width}`,
		)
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

/** Dresses one render of the chat screen. */
function dressChat(tree: any): any {
	const state = { found: false }
	const withList = dressList(tree, state)

	try {
		return walk(withList, settings().avatar === 'inside', true).node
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

/** Wraps a list's renderItem so every row it returns goes through the dresser. */
function wrapRenderItemFor(renderItem: any): any {
	if (typeof renderItem !== 'function') return renderItem
	if (wrappedLists.has(renderItem)) return renderItem

	const wrapped = function (this: any, info: any, ...rest: any[]) {
		const row = renderItem.call(this, info, ...rest)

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
			try {
				return React.cloneElement(element, { ...props, renderItem: wrapped })
			} catch (error) {
				noteError('list clone', error)
				return element
			}
		}
		return element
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

	if (typeof patch !== 'function') {
		log('the patcher has no after(), so no element hook was attached')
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
		if (typeof runtime?.[key] !== 'function') continue
		attemptPatch(`hook ${key}`, cleanup, () => patch(runtime, key, hook))
	}

	if (typeof react?.createElement !== 'function') {
		log('createElement is not there, so only the JSX runtime is hooked')
		return
	}
	attemptPatch('hook createElement', cleanup, () => patch(react, 'createElement', hook))
}


/* --------------------------------------------------------------- research --- */

/*
 * A read-only look at what this client would have to expose for a bubble to be
 * drawable from JavaScript: the row the message list builds for one message, the
 * appearance settings the client already has, and the API surface a plugin can
 * reach. It draws nothing. The one hook it adds hands back the row it was given,
 * unchanged, and says what was in it the first time.
 */

/** Twelve lines, whatever happens: his phone froze on a long log once. */
const RESEARCH_LINES = 12
let researchLines = 0
let rowsHooked = false

function say(line: string): void {
	if (researchLines >= RESEARCH_LINES) return
	researchLines++
	log(line.length > 300 ? `${line.slice(0, 300)}...` : line)
}

/** "name:type/arity" for each key, so one line says what an object offers. */
function shape(value: any, limit: number): string {
	try {
		if (value == null) return 'none'
		const keys = Object.keys(value)
		const shown = keys.slice(0, limit).map(key => {
			const member = (value as any)[key]
			const kind = typeof member
			const arity = kind === 'function' ? `/${member.length}` : ''
			return `${key}:${kind}${arity}`
		})
		const rest = keys.length > limit ? ` +${keys.length - limit}` : ''
		return `${shown.join(' ') || 'none'}${rest}`
	} catch {
		return 'unreadable'
	}
}

/** The key names of an object, which is what a row's fields are. */
function keysOf(value: any, limit = 44): string {
	try {
		if (value == null) return 'none'
		const keys = Object.keys(value)
		const shown = keys.slice(0, limit).join(', ')
		const rest = keys.length > limit ? ` +${keys.length - limit}` : ''
		return `${shown || 'none'}${rest}`
	} catch {
		return 'unreadable'
	}
}

/** Every initialized module whose export, or default, carries this name. */
function findNamed(name: string): any[] {
	const found: any[] = []
	try {
		const filter = createFilterGenerator(
			([wanted]: any[], _id: string, exports: any) => {
				try {
					const candidate = exports?.default ?? exports
					return (
						(typeof exports === 'function' && exports.name === wanted) ||
						(typeof candidate === 'function' && candidate.name === wanted)
					)
				} catch {
					return false
				}
			},
			([wanted]: any[]) => `com.z3em99.message-bubbles.named(${wanted})`,
			FilterScopes?.Initialized,
		)
		attach(filter, (module: any) => found.push(module))
	} catch (error) {
		noteError('find named', error)
	}
	return found
}

/*
 * The message list builds each row from a message with RowManager.generate, which
 * is where a row's own fields are decided. If a row can carry a background, that
 * is the field to look for; if it cannot, no JavaScript in this client can draw a
 * bubble and the answer is the client's native side.
 */
function researchRows(cleanup: (fn: () => void) => void): void {
	if (rowsHooked) return
	const modules = findNamed('RowManager')
	if (modules.length === 0) {
		say('rows: no RowManager module yet')
		return
	}

	const module = modules[0]
	const Rows = typeof module === 'function' ? module : module?.default
	const proto = Rows?.prototype
	if (!proto || typeof proto.generate !== 'function') {
		say(`rows: RowManager found, generate is ${typeof proto?.generate}`)
		return
	}

	rowsHooked = true
	say(`rows: RowManager offers ${keysOf(proto)}`)

	let seen = false
	try {
		cleanup(
			after(proto, 'generate', (row: any) => {
				if (!seen) {
					seen = true
					try {
						say(`row fields: ${keysOf(row)}`)
						say(`message fields: ${keysOf(row?.message)}`)
					} catch (error) {
						noteError('row fields', error)
					}
				}
				return row
			}),
		)
	} catch (error) {
		noteError('row hook', error)
	}
}

/** What the client's own message-appearance settings are set to right now. */
function researchAppearance(): void {
	try {
		const store = (Stores as any)?.AccessibilityStore
		const state = typeof store === 'function' ? store() : (store?.getState?.() ?? store)
		say(
			`appearance: roleStyle ${state?.roleStyle ?? 'not set'}, officialMessageStyle ${state?.officialMessageStyle ?? 'not set'}`,
		)
	} catch (error) {
		noteError('appearance', error)
	}
}

/** What the runtime global offers a plugin, member by member. */
function researchApi(): void {
	try {
		const root = (globalThis as any).valenced ?? {}
		say(`api: ${shape(root, 26)}`)
		for (const name of ['modules', 'patcher', 'react', 'discord', 'plugins', 'utils']) {
			const value = (root as any)[name]
			if (value == null) continue
			say(`api ${name}: ${shape(value, 16)}`)
		}
	} catch (error) {
		noteError('api', error)
	}
}

function research(cleanup: (fn: () => void) => void): void {
	try {
		researchAppearance()
		researchApi()
	} catch (error) {
		noteError('research', error)
	}

	const tryRows = (): void => {
		try {
			researchRows(cleanup)
		} catch (error) {
			noteError('rows', error)
		}
	}

	const relax = (timer: any): void => {
		try {
			// Node's timer, in the harness, would otherwise hold the run open.
			if (timer && typeof timer.unref === 'function') timer.unref()
		} catch {
			// A phone's timer is a number and has nothing to relax.
		}
	}

	try {
		relax(setTimeout(tryRows, 5000))
		relax(setTimeout(tryRows, 15000))
	} catch {
		// No timers: the row research is skipped rather than the plugin broken.
	}
}

/* ----------------------------------------------------------------- start --- */

/*
 * Nothing in this client gives JavaScript a per-message view to style: the chat
 * list is a native host component, and 1.0.17 to 1.0.19 proved it - no message
 * element, no bubble store, no bubble module. So the bubble is drawn by the jar
 * beside this script, which hooks the Android message view, and all the JS does is
 * hand it the settings and take them back off on stop.
 */
/**
 * The version this build is running as.
 *
 * Two sources, in order. First the manifest the client loaded: the only thing that
 * knows which build is actually installed. It hands it over as an object - the
 * client's PluginVersion is `{ nums: [1, 2, 3] }`, not a string - which is why 1.2.2
 * logged "version unknown" even though the manifest was right there. Second, the
 * version this script was built from, baked in from the same manifest.json by
 * build.mjs, so a real install can never fail to name its build.
 */
declare const __MESSAGE_BUBBLES_VERSION__: string

/** The client's own version formatter, when it is there. */
function clientVersionText(value: any): string | null {
	try {
		const utils = (globalThis as any).valenced?.plugins?.utils
		const format = utils?.formatVersion
		if (typeof format === 'function') {
			const text = format(value)
			if (typeof text === 'string' && text.trim()) return text.trim()
		}
	} catch {
		// No formatter, or it did not like the value: fall through to our own.
	}
	return null
}

/** A version in any of the shapes the client uses, as text. */
function versionText(value: any): string | null {
	if (value == null) return null
	if (typeof value === 'string') return value.trim() || null
	if (typeof value === 'number') return String(value)
	if (Array.isArray(value)) return value.length > 0 ? value.join('.') : null
	if (typeof value !== 'object') return null

	const formatted = clientVersionText(value)
	if (formatted) return formatted

	if (Array.isArray(value.nums)) {
		const numbers = value.nums.join('.')
		if (!numbers) return null
		return value.label ? `${numbers}-${value.label}` : numbers
	}
	if (typeof value.version === 'string') return value.version.trim() || null
	if (typeof value.major === 'number') {
		return [value.major, value.minor ?? 0, value.patch ?? 0].join('.')
	}
	return null
}

function runningVersion(api: any, self: any): string {
	const manifest = api?.plugin?.manifest
	const candidates = [
		manifest?.version,
		api?.unscoped?.plugin?.manifest?.version,
		api?.manifest?.version,
		self?.manifest?.version,
		api?.plugin?.version,
		api?.version,
	]

	for (const candidate of candidates) {
		try {
			const text = versionText(candidate)
			if (text) return text
		} catch {
			// A manifest that refuses to be read is not a reason to stop starting.
		}
	}

	return __MESSAGE_BUBBLES_VERSION__ || 'version unknown'
}

export default plugin({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start(this: any, api: any) {
		const { cleanup, jsonStorage } = api ?? {}
		bind(jsonStorage)
		log(`Message Bubbles ${runningVersion(api, this)} started`)

		try {
			const missing = missingRuntime()
			if (missing.length > 0) log(`runtime missing: ${missing.join(', ')}`)
		} catch (error) {
			noteError('runtime check', error)
		}

		const current = settings()
		log(current.bubbleOn === false ? 'bubble: off' : 'bubble: on, sent to the jar')
		pushStyle(current)
		logMeId()
		// The two colours as they go out, and whether the jar can tell his own messages
		// apart yet: the only way to see from a log why every bubble came out one colour.
		logColours(current)
		logMineMode()
		retryMeId(current)

		// The row hook costs work on every message row, so it is only on while its
		// switch is on. With the switch off nothing is attached to the row builder.
		syncRowHook()

		cleanup(() => {
			stopRowHook()
			bind(null)
			clearStyle()
		})
	},
	SettingsComponent,
})
