/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Tap a component and read it. Presses are wrapped only while the picker is
 * armed, so the app's own buttons behave exactly as they always do the rest of
 * the time; the press still runs, and what it was made of is kept for the
 * React tab.
 */

import { findInReactFiber } from '@valenced/utils/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { push } from './buffer'
import { describe } from './capture'
import { redact } from './redact'

export interface Picked {
	name: string
	props: Array<[string, string]>
	hooks: string[]
	note?: string
}

/** React Native's own primitives: a tap inside one of these belongs to the component around it. */
const PRIMITIVES = new Set([
	'View',
	'Text',
	'Pressable',
	'TouchableOpacity',
	'TouchableWithoutFeedback',
	'TouchableHighlight',
	'ScrollView',
	'FlatList',
	'SectionList',
	'Image',
	'ImageBackground',
	'VirtualizedList',
	'AnimatedComponent',
	'AnimatedView',
	'AnimatedText',
	'Fragment',
	'RCTView',
	'RCTText',
	'RCTScrollView',
	'RCTImage',
	'Button',
	'TextInput',
])

let armed = false
let picked: Picked | null = null
let unpatch: (() => boolean) | undefined
const listeners = new Set<() => void>()

function notify(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {}
	}
}

export function subscribePicker(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function isArmed(): boolean {
	return armed
}

export function getPicked(): Picked | null {
	return picked
}

export function disarm(): void {
	armed = false
	uninstall()
	notify()
}

export function arm(): void {
	armed = true
	install()
	notify()
}

export function toggleArm(): void {
	if (armed) disarm()
	else arm()
}

function uninstall(): void {
	try {
		unpatch?.()
	} catch {}
	unpatch = undefined
}

/** Wraps Pressable while the picker is armed. Nothing happens to a press when it is not. */
function install(): void {
	if (unpatch) return
	try {
		const reactNative = (valenced as unknown as Record<string, any>)?.react?.ReactNative
		const Pressable = reactNative?.Pressable
		if (!Pressable) return

		unpatch = insteadJSX(Pressable, (args: unknown[], jsx: (...params: any[]) => any) => {
			const [type, props, key] = args as [unknown, Record<string, any>, unknown]
			if (!armed) return jsx(type, props, key)

			const original = props?.onPress
			const wrapped = {
				...props,
				onPress: function (this: unknown, ...rest: unknown[]) {
					try {
						capture(props)
					} catch {}
					try {
						armed = false
						uninstall()
						notify()
					} catch {}
					return typeof original === 'function' ? Reflect.apply(original, this, rest) : undefined
				},
			}
			return jsx(type, wrapped, key)
		})
	} catch {
		unpatch = undefined
	}
}

function nameOf(node: Record<string, any>): string {
	try {
		const type = node?.type
		if (typeof type === 'function') return type.displayName || type.name || 'Component'
		if (typeof type === 'string') return type
	} catch {}
	return 'Component'
}

function isComponent(node: unknown): boolean {
	try {
		const type = (node as Record<string, any>)?.type
		if (typeof type !== 'function') return false
		const name = type.displayName || type.name
		return typeof name === 'string' && name.length > 0 && !PRIMITIVES.has(name)
	} catch {
		return false
	}
}

/** A plain walk of the element tree, for a client where the finder is missing. */
function walk(node: unknown, depth = 0): Record<string, any> | null {
	if (!node || depth > 24) return null
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = walk(child, depth + 1)
			if (found) return found
		}
		return null
	}
	if (typeof node !== 'object') return null
	if (isComponent(node)) return node as Record<string, any>
	try {
		return walk((node as Record<string, any>)?.props?.children, depth + 1)
	} catch {
		return null
	}
}

function propRows(props: Record<string, any> | undefined): Array<[string, string]> {
	const rows: Array<[string, string]> = []
	try {
		if (!props || typeof props !== 'object') return rows
		for (const key of Object.keys(props).slice(0, 24)) {
			if (key === 'children') continue
			let value: string
			try {
				const raw = props[key]
				value = typeof raw === 'function' ? '[Function]' : describe(raw)
			} catch {
				value = '[unreadable]'
			}
			if (value.length > 160) value = `${value.slice(0, 160)} …`
			rows.push([key, redact(value)])
		}
	} catch {}
	return rows
}

/** Hook state, when this build keeps a fiber on the element. */
function hooksOf(node: Record<string, any>): { hooks: string[]; note?: string } {
	const hooks: string[] = []
	try {
		const fiber = node?._owner ?? node?.__fiber ?? node?._debugOwner
		let state = fiber?.memoizedState
		let index = 0
		while (state && index < 8) {
			let text: string
			try {
				text = describe(state.memoizedState)
			} catch {
				text = '[unreadable]'
			}
			if (text.length > 120) text = `${text.slice(0, 120)} …`
			hooks.push(text)
			state = state.next
			index++
		}
	} catch {}
	if (hooks.length === 0) {
		return { hooks, note: 'Hook values are not readable on this build.' }
	}
	return { hooks }
}

function capture(props: Record<string, any> | undefined): void {
	let found: Record<string, any> | null = null
	try {
		found = (findInReactFiber(props?.children as never, isComponent as never) as Record<string, any>) ?? null
	} catch {}
	if (!found) found = walk(props?.children)

	if (!found) {
		picked = {
			name: 'Nothing found',
			props: [],
			hooks: [],
			note: 'No component was under that tap.',
		}
		push('react', 'react', 'Picked: nothing under that tap')
		notify()
		return
	}

	const name = nameOf(found)
	const { hooks, note } = hooksOf(found)
	picked = { name, props: propRows(found?.props), hooks, note }
	push('react', 'react', `Picked ${name}`)
	notify()
}
