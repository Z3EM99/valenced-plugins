/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Where the chip is drawn: beside the message bar, not around it.
 *
 * 1.0.1 wrapped the message bar in a view of its own. That changed the shape of
 * the chat tree every other plugin walks, and Transparent Chat stopped finding
 * the composer band it dresses. So nothing about the bar is touched now: its
 * component is only looked up, so its element can be recognised, and the chip
 * is put next to that element inside the container that already holds both.
 * The bar keeps the same component, the same props and the same parent, and the
 * chip sits above it in the same column, which is where it was meant to be.
 *
 * The chip is its own component, so a plugin that walks the chat's elements
 * sees one node it does not recognise rather than a changed composer.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { after, instead } from '@valenced/patcher'
import { StyleSheet, View } from 'react-native'
import { cloneElement, createElement, isValidElement } from 'react'
import { UndoChip } from './chip'
import { ChipGuard } from './guard'
import { UndoToggle } from './toggle'
import { settings } from './store'
import { log, noteError } from './log'
import type { Filter } from '@valenced/modules/finders/filters'
import type { ReactNode } from 'react'

type Any = Record<string, any>

/**
 * The message bar: its module, and the component it exported before any other
 * plugin wrapped it. Both are kept because the chat may render either one — the
 * module's current export, or the binding it took at load.
 */
let barModule: Any | null = null
let bar: Any | null = null

function rememberBar(exports: Any): void {
	if (!barModule) barModule = exports ?? null
	if (!bar && typeof exports?.type === 'function') bar = exports.type
}

/**
 * The bar's component is remembered as soon as this file is evaluated, before
 * another plugin has had a chance to wrap it: the identity is what lets the chip
 * be placed beside the bar instead of around it. The same lookup is repeated
 * when the plugin starts, in case the registry was not up this early.
 */
try {
	getModules(withComponentNamed('ChatInput'), rememberBar)
} catch {
	// The lookup at start covers it.
}
let patched = false
let saidNothing = false
let saidNoHeader = false
let saidNoActions = false

/** A module whose component carries this name, however it was wrapped. */
function withComponentNamed(name: string): Filter<{ Result: any; Scopes: any }> {
	const filter = createFilterGenerator(
		([wanted], _id, exports: Any) => {
			const type = exports?.type
			if (typeof type === 'function') {
				if (type.displayName === wanted || type.name === wanted) return true
			}
			const fallback = exports?.default
			const inner = typeof fallback === 'function' ? fallback : fallback?.type
			return (
				typeof inner === 'function' &&
				(inner.displayName === wanted || inner.name === wanted)
			)
		},
		([wanted]) => `com.z3em99.undo-send.chatInput(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (wanted: string) => Filter<{ Result: any; Scopes: any }>
	return filter(name)
}

/**
 * Where a module keeps its component. Discord exports them as `type`, as
 * `default`, or as `default.type`, and the patch has to land on whichever it is.
 */
function patchable(exports: Any): { target: Any; key: string } | null {
	if (!exports) return null
	if (typeof exports.type === 'function') return { target: exports, key: 'type' }
	if (typeof exports.default === 'function') return { target: exports, key: 'default' }
	const fallback = exports.default
	if (fallback && typeof fallback.type === 'function') {
		return { target: fallback, key: 'type' }
	}
	return null
}

/** The chip and its guard, as one node the chat's own tree never looks inside. */
function ChipSlot() {
	return (
		<ChipGuard>
			<UndoChip />
		</ChipGuard>
	)
}

function isBar(node: unknown): boolean {
	if (!isValidElement(node)) return false
	const type = (node as Any).type
	for (const candidate of [bar, barModule?.type]) {
		if (!candidate) continue
		if (type === candidate || type?.type === candidate) return true
	}
	// Last resort: the name the component carries, which survives an untouched
	// build and costs nothing when the identity above already answered.
	const name =
		type?.displayName ?? type?.name ?? type?.type?.displayName ?? type?.type?.name
	return name === 'ChatInput'
}

/**
 * The row of buttons at the right end of the message bar, by the path Discord
 * imports it from. This is the same hook the Translator plugin uses for the
 * button it puts in the bar: the module is asked for by its own source path, and
 * its component is patched so the row it draws gains one more button - the one
 * that lands beside the emoji.
 */
const ACTIONS_PATH = 'modules/chat_input/native/action_buttons/ChatInputRightActions.tsx'

/** The names a chat header carries in the builds this plugin has seen. */
const HEADER_NAMES = ['ChannelHeader', 'ChatHeader', 'ChannelTitle', 'HeaderBar']

/** Whether this element is the chat header, by the name its component carries. */
function isHeader(node: unknown): boolean {
	if (!isValidElement(node)) return false
	const type = (node as Any).type
	const name =
		type?.displayName ?? type?.name ?? type?.type?.displayName ?? type?.type?.name
	return typeof name === 'string' && HEADER_NAMES.includes(name)
}

/** The same element with one more child at its end. */
function addChild(element: Any, key: string): Any {
	const children = element.props?.children
	const list = Array.isArray(children)
		? [...children]
		: children === undefined || children === null
			? []
			: [children]
	list.push(createElement(UndoToggle, { key }))
	return cloneElement(element as never, { children: list } as never)
}

/**
 * The on/off control in the message bar, beside the emoji.
 *
 * The row of action buttons is reached by the path Discord imports it from, the
 * same way the Translator plugin reaches it, and its component is patched so the
 * row it draws carries one more button. The message bar itself is not touched,
 * so a plugin that walks the chat still finds it where it expects it.
 */
export function installActionsToggle(cleanup: (fn: () => unknown) => unknown): void {
	let done = false
	try {
		cleanup(
			getModuleWithImportedPath(ACTIONS_PATH, (found: Any) => {
				if (done) return
				const component = found?.default ?? found
				if (!component || typeof component.type !== 'function') return
				try {
					cleanup(
						after(component, 'type', (element: Any) => {
							try {
								if (settings().placement !== 'bar') return element
								if (!isValidElement(element)) return element
								return addChild(element as Any, 'undo-send-toggle')
							} catch (error) {
								noteError('actions toggle', error)
								return element
							}
						}),
					)
					done = true
					log('the on/off control sits in the message bar')
				} catch (error) {
					noteError('actions toggle patch', error)
				}
			}),
		)
	} catch (error) {
		noteError('actions toggle lookup', error)
	}
	if (!done && !saidNoActions) {
		saidNoActions = true
		log('the row at the right of the message bar was not found, so no on/off control there')
	}
}

/**
 * The chip, placed immediately before the message bar in whichever children
 * list holds it. Nothing else in the tree is rebuilt.
 */
function withToggle(node: ReactNode): ReactNode {
	const placement = settings().placement
	if (placement === 'off') return node

	if (Array.isArray(node)) {
		let changed = false
		const walked = node.map(child => {
			const out = withToggle(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? walked : node
	}

	if (!isValidElement(node)) return node

	const element = node as Any

	const children = element.props?.children
	if (children === undefined || children === null) return node

	const next = withToggle(children as ReactNode)
	if (next === children) return node
	return cloneElement(element as never, { children: next } as never)
}

/**
 * The chip, placed immediately before the message bar in whichever children
 * list holds it. Nothing else in the tree is rebuilt.
 */
function withChip(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		const at = node.findIndex(isBar)
		if (at >= 0) {
			const next = [...node]
			next.splice(at, 0, createElement(ChipSlot, { key: 'undo-send-chip' }))
			return next
		}
		let changed = false
		const walked = node.map(child => {
			const out = withChip(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? walked : node
	}

	if (!isValidElement(node)) return node

	const element = node as Any
	const children = element.props?.children
	if (children === undefined || children === null) return node

	const next = withChip(children as ReactNode)
	if (next === children) return node
	return cloneElement(element as never, { children: next } as never)
}

/**
 * The on/off control in the chat header, beside the name of the chat.
 *
 * The header's title is drawn by Discord's own shared header module, the one Jump
 * to Date puts its calendar button beside and Custom Text Color paints a name
 * colour through: the module that carries `renderChannelTitle`. It is found the
 * way those two find it, by those props rather than by a component name, and the
 * title is drawn inside a row of ours with the control after it. A build that
 * answers none of that simply has no control in the header, and the log says so.
 */
function HeaderRow({ title }: { title: ReactNode }) {
	return (
		<View style={styles.headerRow}>
			{title}
			<UndoToggle variant="header" />
		</View>
	)
}

export function installHeaderToggle(cleanup: (fn: () => unknown) => unknown): void {
	let done = false
	try {
		cleanup(
			getModules(
				withProps('renderChannelTitle', 'renderGroupDMIcon'),
				(module: Any) => {
					if (done) return
					const host =
						typeof module?.renderChannelTitle === 'function'
							? module
							: module?.default
					if (typeof host?.renderChannelTitle !== 'function') {
						log('the chat header module has no renderChannelTitle')
						return
					}
					try {
						cleanup(
							instead(host, 'renderChannelTitle', function (
								this: unknown,
								args: unknown[],
								original: (...params: unknown[]) => unknown,
							) {
								const tree = Reflect.apply(original, this, args)
								try {
									if (settings().placement !== 'header') return tree
									// Only a chat has a name and options; other headers keep their layout.
									if (typeof args?.[0] !== 'string') return tree
									if (!isValidElement(tree)) return tree
									return createElement(HeaderRow, {
										key: 'undo-send-header',
										title: tree as ReactNode,
									})
								} catch (error) {
									noteError('header toggle', error)
									return tree
								}
							}),
						)
						done = true
						log('the on/off control is ready for the chat header')
					} catch (error) {
						noteError('header toggle patch', error)
					}
				},
				{ max: 1 } as never,
			),
		)
	} catch (error) {
		noteError('header lookup', error)
	}
	if (!done && !saidNoHeader) {
		saidNoHeader = true
		log('the chat header was not found, so no on/off control there')
	}
}

export function installChip(cleanup: (fn: () => unknown) => unknown): void {
	try {
		cleanup(
			getModules(withComponentNamed('ChatInput'), (exports: Any) => {
				const before = bar
				rememberBar(exports)
				if (bar && !before) log('the message bar was found')
			}),
		)
	} catch (error) {
		noteError('chat input lookup', error)
	}

	try {
		cleanup(
			getModules(withComponentNamed('MessagesConnected'), (exports: Any) => {
				if (patched) return
				const spot = patchable(exports)
				if (!spot) return
				try {
					cleanup(
						instead(spot.target, spot.key, function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							try {
								const next = withToggle(withChip(tree as ReactNode))
								if (next === tree && !saidNothing) {
									saidNothing = true
									log('the message bar was not in the chat tree, so no chip')
								}
								return next
							} catch (error) {
								noteError('chip', error)
								return tree
							}
						}),
					)
					patched = true
					log('the chip sits beside the message bar')
				} catch (error) {
					noteError('chip patch', error)
				}
			}),
		)
	} catch (error) {
		noteError('chat lookup', error)
	}
}

const styles = StyleSheet.create({
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		flexShrink: 1,
	},
})
