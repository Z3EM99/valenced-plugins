import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { Fragment, cloneElement, isValidElement } from 'react'
import { View } from 'react-native'
import SettingsComponent from './settings'
import { DefaultSettings, buildGlass } from './glass'
import type { JsonStorage } from '@valenced/json-storage'
import type { Filter, FilterGenerator } from '@valenced/modules/finders/filters'
import type { FC, MemoExoticComponent, ReactElement, ReactNode } from 'react'
import type { Settings } from './glass'

let storage: JsonStorage<Settings>

const settings = (): Settings => ({ ...DefaultSettings, ...storage?.cache })

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, jsonStorage, logger }) {
		storage = jsonStorage

		cleanup(
			getModules(withDisplayName('ChatInput'), ChatInput => {
				if (typeof ChatInput?.type !== 'function') return

				// The patcher calls a component hook with (args, original) and binds
				// `this` to the component, which is what the original is applied to.
				const hook = function (
					this: unknown,
					args: unknown[],
					original: (...params: unknown[]) => unknown,
				) {
					const tree = Reflect.apply(original, this, args)
					if (!settings().enabled) return tree
					try {
						return decorate(tree as ReactNode)
					} catch (error) {
						logger.warn(`could not dress the message bar: ${String(error)}`)
						return tree
					}
				}

				cleanup(instead(ChatInput, 'type', hook as any))

				logger.log('Liquid Chat is dressing the message bar')
			}),
		)
	},

	SettingsComponent,
})

/** Walks the message bar's own render output and adds the glass to its box. */
function decorate(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = decorate(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<{ style?: unknown; children?: ReactNode }>
	const props = element.props
	if (!props) return node

	if (isMessageBar(props)) return dress(element)

	const children = decorate(props.children)
	return children === props.children
		? node
		: cloneElement(element, { children })
}

/** The glass itself: the tinted box, plus a frost layer that softens the highlight. */
function dress(element: ReactElement<{ style?: unknown; children?: ReactNode }>) {
	const glass = buildGlass(settings())

	return cloneElement(element, {
		style: [element.props.style, glass.box],
		children: [
			<View key="liquid-chat-frost" pointerEvents="none" style={glass.frost}>
				<View style={glass.glow} />
			</View>,
			<Fragment key="liquid-chat-content">{element.props.children}</Fragment>,
		],
	})
}

interface BarProps {
	style?: unknown
	children?: ReactNode
	collapsable?: boolean
	onLayout?: unknown
	onStartShouldSetResponder?: unknown
}

/**
 * The input box is the one view in the message bar that is a column, clips its
 * children and carries its own rounded background. Discord also marks it as a
 * responder target, which is the fallback when its styles are not plain objects.
 */
function isMessageBar(props: BarProps): boolean {
	const flat = flatten(props.style)

	if (flat) {
		const looksLikeInputBox =
			flat.flexDirection === 'column' &&
			flat.overflow === 'hidden' &&
			typeof flat.borderRadius === 'number' &&
			typeof flat.borderWidth === 'number' &&
			typeof flat.backgroundColor === 'string'

		if (looksLikeInputBox) return true
	}

	return (
		props.collapsable === false &&
		Array.isArray(props.style) &&
		typeof props.onLayout === 'function' &&
		'accessibilityElementsHidden' in props
	)
}

function flatten(style: unknown): Record<string, unknown> | null {
	if (!style) return null
	if (Array.isArray(style)) {
		const merged: Record<string, unknown> = {}
		for (const entry of style) {
			const flat = flatten(entry)
			if (flat) Object.assign(merged, flat)
		}
		return merged
	}
	if (typeof style !== 'object') return null
	return style as Record<string, unknown>
}

type WithDisplayName = FilterGenerator<
	<P = object>(
		name: string,
	) => Filter<{
		Result: MemoExoticComponent<FC<P>>
		Scopes: [typeof FilterScopes.Initialized]
	}>
>

const withDisplayName = createFilterGenerator(
	([name], _id, exports: any) => exports?.type?.displayName === name,
	([name]) => `com.z3em99.liquid-chat.displayName(${name})`,
	FilterScopes.Initialized,
) as WithDisplayName
