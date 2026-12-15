/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	withName,
	withProps,
} from '@valenced/modules/finders/filters'
import { before, instead } from '@valenced/patcher'
import { React, ReactJSXRuntime } from '@valenced/react'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { cloneElement, createElement } from 'react'
import { View } from 'react-native'
import { ONLINE_LABEL, longLabel, shortLabel } from './labels'
import { log, noteError } from './log'
import { isAvailable, lineFor } from './presence'
import { settings } from './store'
import { findNode, underNamedChild } from './tree'
import { DotLine, Line } from './ui'
import type { ReactElement, ReactNode } from 'react'

type Cleanup = (fn: () => unknown) => unknown
type Any = Record<string, any>

const stores = () => Stores as unknown as Record<string, any>

/** The DM that is open, and the one person in it. */
function openContact(): string | undefined {
	try {
		const id = stores()?.SelectedChannelStore?.getChannelId?.()
		if (!id) return undefined
		const channel = stores()?.ChannelStore?.getChannel?.(id)
		const recipients = channel?.recipients
		if (!Array.isArray(recipients) || recipients.length !== 1) return undefined
		return String(recipients[0])
	} catch {
		return undefined
	}
}

/** withName cannot see through memo(), so the name is read from either shape. */
const withMemoComponent = createFilterGenerator(
	([name]: [string], _scope: unknown, exports: Any) =>
		(exports?.type?.displayName ?? exports?.type?.name) === name,
	([name]: [string]) => `z3em99.last-seen.memo(${name})`,
) as unknown as (name: string) => any

/**
 * Patches one of Discord's components by the name it keeps. Discord exports the
 * same component in a few shapes, so every shape is tried.
 */
function patchComponent(
	cleanup: Cleanup,
	name: string,
	transform: (tree: ReactNode, props: Any) => ReactNode,
): void {
	let found = false

	const run = (host: Any, key: string) => {
		if (found) return
		try {
			cleanup(
				instead(host, key, function (this: unknown, args: any[], original: any) {
					const tree = Reflect.apply(original, this, args)
					try {
						return transform(tree as ReactNode, args?.[0])
					} catch (error) {
						noteError(name, error)
						return tree
					}
				}),
			)
			found = true
			log(`${name}: patched`)
		} catch (error) {
			noteError(name, error)
		}
	}

	try {
		cleanup(
			getModules(
				withName<Any>(name),
				(module: Any) => {
					if (typeof module?.type === 'function') run(module, 'type')
				},
				{ max: 1 } as never,
			),
		)
	} catch {
		// Not exported under its own name.
	}

	try {
		cleanup(
			getModules(
				withMemoComponent(name),
				(module: Any) => {
					if (typeof module?.type === 'function') run(module, 'type')
				},
				{ max: 1 } as never,
			),
		)
	} catch {
		// Not a memo export.
	}

	try {
		cleanup(
			getModules(
				withProps<Any>(name),
				(module: Any) => {
					if (typeof module?.[name] === 'function') run(module, name)
				},
				{ max: 1 } as never,
			),
		)
	} catch {
		// Not a named export in a module.
	}
}

// 1. THE DM HEADER

/**
 * Discord's status line is a different component in each place it draws one and
 * has no name to look it up by, so it is recognised as the element is created:
 * the component that takes a person and a text style. Its own English text is
 * replaced by the Arabic line.
 */
const ours = new WeakSet<object>()
const wrappers = new WeakMap<object, Any>()

function wrapStatus(type: Any): Any {
	let wrapper = wrappers.get(type)
	if (!wrapper) {
		wrapper = function Status(props: Any) {
			try {
				const text = settings().header
					? lineFor(props?.userId, shortLabel, ONLINE_LABEL)
					: undefined
				if (text) return createElement(Line, { text })
			} catch (error) {
				noteError('status', error)
			}
			return createElement(type as never, props)
		}
		ours.add(wrapper)
		wrappers.set(type, wrapper)
	}
	return wrapper
}

function beforeElement(args: any[]): any[] {
	try {
		const [type, props] = args
		if (!settings().enabled || !settings().header) return args
		if (typeof type !== 'function' || !props) return args
		if (typeof props.userId !== 'string' || props.textStyle === undefined) {
			return args
		}
		if (ours.has(type)) return args
		args[0] = wrapStatus(type)
	} catch {
		// A tree this cannot read is left alone.
	}
	return args
}

// 2. THE STRIP ABOVE THE MESSAGE BAR

function inComposer(tree: ReactNode): ReactNode {
	const current = settings()
	if (!current.strip) return tree
	const contact = openContact()
	if (!contact) return tree
	const text = lineFor(contact, longLabel, ONLINE_LABEL)
	if (!text) return tree

	return createElement(
		View,
		{ style: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2 } },
		createElement(Line, { text, align: 'right' }),
		tree,
	)
}

// 3. THE DM LIST

function inDmList(tree: ReactNode): ReactNode {
	const current = settings()
	if (!current.list) return tree
	return underNamedChild(
		tree,
		['UsernameWithEffects', 'GuildTagChiplet', 'DisplayName'],
		userId => {
			const text = lineFor(userId, shortLabel, ONLINE_LABEL)
			if (!text) return null
			return current.dot && isAvailable(userId)
				? createElement(DotLine, { text })
				: createElement(Line, { text })
		},
	)
}

// 4. THE PROFILE

function clockIcon(): Any | undefined {
	try {
		return lookupGeneratedIconComponent(
			'ClockIcon',
			'ClockSmallIcon',
			'IconClock',
		) as Any
	} catch {
		return undefined
	}
}

function onProfile(tree: ReactElement<Any>): ReactNode {
	const current = settings()
	if (!current.profile) return tree
	const holder = findNode(
		tree,
		element => typeof element.props?.user?.id === 'string',
	)
	const userId = holder?.props?.user?.id
	if (!userId) return tree
	const text = lineFor(String(userId), longLabel, ONLINE_LABEL)
	if (!text) return tree

	const Icon = clockIcon()
	const row = createElement(
		View,
		{
			style: {
				flexDirection: 'row',
				alignItems: 'center',
				marginTop: 8,
			},
		},
		Icon
			? createElement(Icon as never, { size: 'xs', key: 'clock' } as never)
			: null,
		createElement(View, { style: { marginStart: Icon ? 6 : 0 } }, [
			createElement(Line, { text, key: 'line' }),
		]),
	)

	const kids = tree.props.children
	const children = Array.isArray(kids) ? [...kids, row] : [kids, row]
	return cloneElement(tree, undefined, ...(children as never[]))
}

/** Registers all four surfaces. */
export function patchSurfaces(cleanup: Cleanup): void {
	cleanup(before(ReactJSXRuntime, 'jsx', beforeElement as never))
	cleanup(before(ReactJSXRuntime, 'jsxs', beforeElement as never))
	cleanup(before(React, 'createElement', beforeElement as never))
	patchComponent(cleanup, 'ChatInput', tree => inComposer(tree))
	patchComponent(cleanup, 'MessagesItemChannelContent', tree => inDmList(tree))
	patchComponent(cleanup, 'UserProfilePrimaryInfo', (tree, props) => {
		if (!tree) return tree
		return onProfile(tree as ReactElement<Any>)
	})
}
