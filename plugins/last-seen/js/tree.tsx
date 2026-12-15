/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { findInReactFiber } from '@valenced/utils/react'
import { cloneElement, createElement } from 'react'
import { View } from 'react-native'
import type { ReactElement, ReactNode } from 'react'

export type Any = Record<string, any>

/** Some of Discord's elements carry an older $$typeof, which isValidElement rejects. */
export function isElement(node: unknown): node is ReactElement<Any> {
	const candidate = node as { $$typeof?: unknown; props?: unknown } | null
	return (
		typeof candidate === 'object' &&
		candidate !== null &&
		candidate.$$typeof !== undefined &&
		typeof candidate.props === 'object'
	)
}

/** The name a component keeps, whether it is plain or wrapped in memo. */
export function nameOf(node: unknown): string | undefined {
	if (!isElement(node)) return undefined
	const type = node.type as Any
	return (
		type?.displayName ??
		type?.name ??
		type?.type?.displayName ??
		type?.type?.name ??
		undefined
	)
}

/** The first node in a rendered tree that matches. */
export function findNode(
	tree: ReactNode,
	match: (node: ReactElement<Any>) => boolean,
): ReactElement<Any> | undefined {
	try {
		return findInReactFiber(tree as ReactElement, match as never) as
			| ReactElement<Any>
			| undefined
	} catch {
		return undefined
	}
}

/** Copies the tree with one node's children replaced. */
export function replaceChildren(
	node: ReactNode,
	target: ReactElement<Any>,
	children: ReactNode,
): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = replaceChildren(child, target, children)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}
	if (!isElement(node)) return node
	if (node === target) return cloneElement(node, undefined, children)

	const kids = node.props.children
	if (kids == null) return node
	const next = replaceChildren(kids, target, children)
	return next === kids ? node : cloneElement(node, undefined, next)
}

/**
 * Puts one line under the element that carries a name, by stacking that element
 * and the line in a column.
 */
export function underNamedChild(
	tree: ReactNode,
	anchors: string[],
	make: (userId: string) => ReactNode,
): ReactNode {
	const parent = findNode(
		tree,
		node =>
			Array.isArray(node.props?.children) &&
			node.props.children.some((child: unknown) =>
				anchors.includes(nameOf(child) ?? ''),
			),
	)
	if (!parent) return tree

	const children = parent.props.children as ReactElement<Any>[]
	const index = children.findIndex(child =>
		anchors.includes(nameOf(child) ?? ''),
	)
	if (index < 0) return tree

	const name = children[index]
	const userId = name?.props?.userId ?? name?.props?.user?.id
	if (!userId) return tree

	const line = make(String(userId))
	if (!line) return tree

	const stacked = createElement(
		View,
		{ style: { flexDirection: 'column', alignItems: 'flex-start' } },
		name,
		line,
	)

	const next = [
		...children.slice(0, index),
		stacked,
		...children.slice(index + 1),
	]
	return cloneElement(parent, undefined, ...next)
}
