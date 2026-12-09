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
import type { ViewStyle } from 'react-native'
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
	// The view the bar sits in carries Discord's own chat-input colour, which is
	// the unthemed strip that shows under the bar. Clearing it lets the chat
	// behind the bar show through instead.
	const holdsBar = hasMessageBar(props.children)
	const style = holdsBar ? [props.style, CLEAR] : props.style

	return children === props.children && !holdsBar
		? node
		: cloneElement(element, { style, children })
}

const CLEAR: ViewStyle = { backgroundColor: 'transparent' }

/** True when one of the direct children is the message bar itself. */
function hasMessageBar(node: ReactNode): boolean {
	if (Array.isArray(node)) return node.some(hasMessageBar)
	if (!isValidElement(node)) return false
	const props = (node as ReactElement<BarProps>).props
	return !!props && isMessageBar(props)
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
			<Fragment key="liquid-chat-content">
				{clearBackgrounds(element.props.children)}
			</Fragment>,
		],
	})
}

/**
 * The bar's own panels paint over the glass, which leaves a bare patch where the
 * chat shows through unfrosted. Every background inside the bar is cleared so the
 * glass covers the whole bar in one piece.
 */
function clearBackgrounds(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = clearBackgrounds(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<{ style?: unknown; children?: ReactNode }>
	const props = element.props
	if (!props) return node

	const flat = flatten(props.style)
	const paints = typeof flat?.backgroundColor === 'string'
	const children = clearBackgrounds(props.children)

	if (!paints && children === props.children) return node

	return cloneElement(element, {
		style: paints ? [props.style, CLEAR] : props.style,
		children,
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
