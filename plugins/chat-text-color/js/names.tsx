/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The username colours, in the two places a name is drawn outside a message:
 * the DM list, and the header of the chat you have open.
 *
 * Both are found in Discord's own source, not by guessing:
 *
 *   modules/main_tabs_v2/native/tabs/messages/items/MessagesItemChannel.tsx
 *     exports MessagesItemChannelFast / Flash / Legend, one per list
 *     implementation; each draws items/channel/MessagesItemChannelContent.tsx,
 *     where the name is the first child of the row that also holds the server
 *     tag and the bot tag (a Text with variant body-md/medium, or the display
 *     name component).
 *
 *   modules/main_tabs_v2/native/channel/header/ChannelHeaderShared.tsx
 *     renderChannelTitle(name, { accessibleTitle, subtitle, disableArrow,
 *     userId, guildId }) returns <ChannelTitle title=… userId=… />. With a
 *     userId it draws the name through UsernameWithEffects, without one it
 *     draws a plain Text. PrivateChannelHeader.tsx calls it with the
 *     recipient's id for a single DM, and with neither id nor guild for a group.
 *
 * The name is painted with a style colour, which every Text keeps: Discord's
 * Text puts the caller's style after its own token colour, so the colour given
 * here wins. Message rows do not go through any of this; they take their name
 * colour from `usernameColor` in rows.ts.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { createElement, isValidElement } from 'react'
import { log, noteError } from './log'
import { settings, useSettings, usernameHexFor } from './store'
import type { ElementType, ReactNode } from 'react'

/** The variant Discord gives the name in the DM list. */
const NAME_VARIANT = 'body-md/medium'
/** The three row components, one for each list Discord can use. */
const ROW_NAMES = [
	'MessagesItemChannelFast',
	'MessagesItemChannelFlash',
	'MessagesItemChannelLegend',
] as const

interface ChannelLike {
	recipients?: string[]
	guild_id?: string
	guildId?: string
	getRecipientId?: () => string
}

interface RowModule {
	MessagesItemChannelFast?: { type?: unknown }
	MessagesItemChannelFlash?: { type?: unknown }
	MessagesItemChannelLegend?: { type?: unknown }
}

const wrappers = new WeakMap<object, ElementType>()
const ours = new WeakSet<object>()
let saidNoRow = false

function channelFor(props: any): ChannelLike | undefined {
	if (props?.channel) return props.channel as ChannelLike
	const id = props?.channelId
	if (typeof id !== 'string') return undefined
	try {
		return (
			Stores as unknown as {
				ChannelStore?: { getChannel?: (id: string) => ChannelLike | undefined }
			}
		)?.ChannelStore?.getChannel?.(id)
	} catch {
		return undefined
	}
}

/** The one person a single DM is with, so their own colour can be used. */
function recipientOf(channel: ChannelLike | undefined): string | undefined {
	if (!channel) return undefined
	const list = channel.recipients
	if (Array.isArray(list) && list.length === 1 && typeof list[0] === 'string') {
		return list[0]
	}
	try {
		const id = channel.getRecipientId?.()
		if (typeof id === 'string') return id
	} catch {
		// No recipient on this record.
	}
	return undefined
}

/** One element, with a colour in its style. */
function painted(node: ReactNode, hex: string): ReactNode {
	if (!isValidElement<any>(node)) return node
	const props = node.props ?? {}
	return createElement(node.type as any, {
		...props,
		style: [props.style, { color: hex }],
	})
}

/** The element whose children start with the name. */
function nameHolder(node: ReactNode, depth = 0): any {
	if (depth > 10) return undefined
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = nameHolder(child, depth + 1)
			if (found) return found
		}
		return undefined
	}
	if (!isValidElement<any>(node)) return undefined
	const props = node.props ?? {}
	const children = props.children
	if (Array.isArray(children) && children.length > 0) {
		const first = isValidElement<any>(children[0]) ? children[0].props : undefined
		if (
			first &&
			(first.variant === NAME_VARIANT || typeof first.userName === 'string')
		) {
			return node
		}
	}
	return nameHolder(children, depth + 1)
}

/** The same row, with its name in another colour. */
function paintName(tree: ReactNode, hex: string): ReactNode {
	const holder = nameHolder(tree)
	if (!holder) return tree
	const children = (holder.props.children as ReactNode[]).slice()
	children[0] = painted(children[0], hex)
	return createElement(holder.type as any, { ...holder.props, children })
}

/** Renders a component the way React would, so its own output can be read. */
function renderInner(type: any, props: any): ReactNode {
	if (typeof type === 'function') {
		if (!type.prototype?.isReactComponent) return type(props)
	} else if (type?.type) {
		return renderInner(type.type, props)
	} else if (type?.render) {
		return type.render(props, null)
	}
	return createElement(type, props)
}

/** Wraps a component so its output can be painted; each one is wrapped once. */
function wrapLayer(type: any): any {
	if (typeof type === 'string' || ours.has(type)) return type
	let wrapper = wrappers.get(type)
	if (!wrapper) {
		const layer = (props: any) => {
			let tree: ReactNode
			try {
				tree = renderInner(type, props)
			} catch (error) {
				noteError('dm row', error)
				return createElement(type as any, props)
			}
			try {
				return paintRow(props, tree)
			} catch (error) {
				noteError('dm row', error)
				return tree
			}
		}
		ours.add(layer)
		wrappers.set(type, layer as ElementType)
		wrapper = layer as ElementType
	}
	return wrapper
}

/**
 * Paints one DM list row. The name sits a component or two inside the row, so
 * when it is not in the tree that came back, the layer that draws it is wrapped
 * and the colour goes on there.
 */
function paintRow(props: any, tree: ReactNode): ReactNode {
	const current = settings()
	if (!current.usernames.enabled) return tree

	const recipient = recipientOf(channelFor(props))
	const hex = usernameHexFor(current, recipient, false)
	if (!hex) return tree

	const paintedTree = paintName(tree, hex)
	if (paintedTree !== tree) return paintedTree

	if (
		isValidElement<any>(tree) &&
		typeof tree.type !== 'string' &&
		tree.props?.children == null
	) {
		return createElement(wrapLayer(tree.type), { ...tree.props })
	}
	if (!saidNoRow) {
		saidNoRow = true
		log('a DM row drew its name in a shape this plugin does not know')
	}
	return tree
}

/** The header's name: a Text with the name as its child, or the display name component. */
function findTitle(node: ReactNode, title: string, depth = 0): any {
	if (depth > 10) return undefined
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findTitle(child, title, depth + 1)
			if (found) return found
		}
		return undefined
	}
	if (!isValidElement<any>(node)) return undefined
	const props = node.props ?? {}
	if (props.children === title || props.userName === title) return node
	return findTitle(props.children, title, depth + 1)
}

/**
 * Discord's header title, drawn again whenever the settings change. The header
 * itself is memoised and would keep the old colour until the screen was rebuilt.
 */
function HeaderTitle({
	element,
	title,
	userId,
}: {
	element: any
	title: string
	userId?: string
}) {
	const current = useSettings()
	const hex = usernameHexFor(current, userId, false)
	if (!hex) return createElement(element.type, element.props)
	let tree: ReactNode
	try {
		tree = renderInner(element.type, element.props)
	} catch (error) {
		noteError('dm header', error)
		return createElement(element.type, element.props)
	}
	const node = findTitle(tree, title)
	return node ? painted(node, hex) : tree
}

/** The DM list rows. */
export function patchDmList(cleanup: (teardown: () => void) => void): void {
	try {
		cleanup(
			getModules(
				withProps<RowModule>(...ROW_NAMES),
				module => {
					let hooked = 0
					for (const name of ROW_NAMES) {
						const row = module?.[name]
						if (!row || typeof row.type !== 'function') continue
						try {
							cleanup(
								instead(row, 'type', function (
									this: unknown,
									args: any[],
									original: (...params: any[]) => any,
								) {
									const tree = Reflect.apply(original, this, args)
									try {
										return paintRow(args?.[0], tree)
									} catch (error) {
										noteError('dm row', error)
										return tree
									}
								}),
							)
							hooked++
						} catch (error) {
							noteError(`dm row ${name}`, error)
						}
					}
					log(
						hooked > 0
							? `DMs in the chat list take a name colour (${hooked} row types)`
							: 'the DM list rows were found but could not be patched',
					)
				},
				{ max: 1 },
			),
		)
	} catch (error) {
		noteError('dm list', error)
	}
}

/** The DM header. */
export function patchDmHeader(cleanup: (teardown: () => void) => void): void {
	try {
		cleanup(
			getModules(
				withProps('renderChannelTitle', 'renderGroupDMIcon'),
				module => {
					const host =
						typeof (module as any)?.renderChannelTitle === 'function'
							? (module as any)
							: (module as any)?.default
					if (typeof host?.renderChannelTitle !== 'function') {
						log('the header module has no renderChannelTitle')
						return
					}
					try {
						cleanup(
							instead(host, 'renderChannelTitle', function (
								this: unknown,
								args: any[],
								original: (...params: any[]) => any,
							) {
								const tree = Reflect.apply(original, this, args)
								try {
									const title = args?.[0]
									const options = args?.[1]
									// A guild channel header is a channel's name, not a person's.
									if (typeof title !== 'string' || !options) return tree
									if (options.guildId) return tree
									const current = settings()
									if (!current.usernames.enabled) return tree
									const hex = usernameHexFor(current, options.userId, false)
									if (!hex || !isValidElement<any>(tree)) return tree
									return createElement(HeaderTitle, {
										key: (tree as any).key ?? undefined,
										element: tree,
										title,
										userId: options.userId,
									})
								} catch (error) {
									noteError('dm header', error)
									return tree
								}
							}),
						)
						log('the DM header takes a name colour')
					} catch (error) {
						noteError('dm header', error)
					}
				},
				{ max: 1 },
			),
		)
	} catch (error) {
		noteError('dm header', error)
	}
}
