/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The way in: a button in the server list, directly under the chat icon.
 *
 * The list measures its rows, so a button cannot simply be dropped into it: the
 * row above would be too short and the next server would be drawn over it. Read
 * All Notifications (dev.nexza.read-all-notifications, by unalivin and kemo)
 * solves this on the same build, and this file follows the shape of its hook
 * exactly, because that is the one that is known to work on the phone:
 *
 *  1. Every element the app draws passes through the shared jsx function, which
 *     is called as jsx(component, props). Two separate hooks are put on it, one
 *     for the component and one for the props.
 *  2. The props hook recognises the server list by its own nativeID and its
 *     sections. It keeps the list's ref, grows the row the button sits under by
 *     the button's height, and wraps the row render function.
 *  3. The row render function knows which row it is drawing, so it hands the
 *     row the kind ("dms", or "favorites" when the list shows one) and the row
 *     component then draws the button under that row.
 *  4. The component hook recognises the row's wrapper by name and swaps it for
 *     one that reads the kind and draws the row plus the button.
 *
 * The list is told to measure itself again whenever the button's height changes.
 */
import { getAssetIdByName } from '@valenced/assets'
import { Design } from '@valenced/discord/design'
import { before } from '@valenced/patcher'
import { React, ReactJSXRuntime } from '@valenced/react'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { log, noteError } from './log'
import { SearchSheet } from './sheet'
import type { ReactElement, ReactNode } from 'react'

type Any = Record<string, any>

/** The name the server list gives each row's wrapper on this build. */
const ROW_WRAPPER = 'GuildsBarAnimatedItemWrapper'
/** The server list's own id, as the build writes it. */
const LIST_ID = 'guilds-bar-fast-list'
/** The row the button belongs under when there are no favorites. */
const CHAT_ROW = { section: 0, item: 0 }
/** The prop that carries the row's kind from the list to the row component. */
const KIND = '__searchEverywhereRow'
/** The button's own margins, above and below it. */
const MARGIN_TOP = 6
const MARGIN_BOTTOM = 2

/** Which row the button belongs under. */
type RowKind = 'dms' | 'favorites'

const Kind = React.createContext<RowKind | null>(null)

/** True while this plugin is drawing, so the hooks never rewrite its own work. */
let drawing = false

/** The height the button adds, the row it belongs under, and the list itself. */
let extra = 0
let rowUnder: RowKind = 'dms'
let listRef: Any = undefined
let listContext: Any = undefined
let foundList = false
let generation = 0
const seenIds = new Set<string>()

function nameOf(value: unknown, depth = 0): string {
	if (depth > 4) return ''
	if (typeof value === 'string') return value
	if (!value || (typeof value !== 'function' && typeof value !== 'object')) return ''
	const holder = value as {
		displayName?: unknown
		name?: unknown
		type?: unknown
		render?: unknown
	}
	if (typeof holder.displayName === 'string' && holder.displayName) return holder.displayName
	if (typeof holder.name === 'string' && holder.name) return holder.name
	return nameOf(holder.type, depth + 1) || nameOf(holder.render, depth + 1)
}

/** Where the favorites row is, when this list shows one. */
function favoritesRow(sections: unknown): { section: number; item: number } | undefined {
	if (!Array.isArray(sections)) return undefined
	const count = sections[1]
	if (typeof count !== 'number' || count <= 0) return undefined
	return { section: 1, item: 0 }
}

let favorites: { section: number; item: number } | undefined

/** Which row the button sits under, for a row being drawn. */
function kindOf(section: unknown, item: unknown): RowKind | undefined {
	if (favorites && section === favorites.section && item === favorites.item) return 'favorites'
	if (section === CHAT_ROW.section && item === CHAT_ROW.item) return 'dms'
	return undefined
}

/** Whether this row is the one the button belongs under. */
function holdsButton(section: unknown, item: unknown): boolean {
	const kind = kindOf(section, item)
	if (!kind) return false
	if (kind === 'favorites') return true
	// With a favorites row above it, the button belongs under that one instead.
	return !favorites
}

/** Asks the list to measure itself again after the button's height changed. */
function remeasure(): void {
	const holder = listRef?.current ?? listRef ?? listContext
	const computer = holder?.state?.fastListComputer
	if (!holder || !computer) return
	const nudge = holder.forceUpdate ?? holder.computeBlocks
	if (typeof nudge !== 'function') return
	try {
		computer.dirty = true
		nudge.call(holder)
	} catch (error) {
		noteError('server list remeasure', error)
	}
}

function setExtra(height: number): void {
	if (!Number.isFinite(height) || height <= 0) return
	if (Math.abs(height - extra) < 0.5) return
	extra = height
	generation++
	remeasure()
}

function clearExtra(): void {
	if (extra === 0) return
	extra = 0
	generation++
	remeasure()
}

/** The button, and the sheet it opens. */
function Entry(): ReactElement {
	const [open, setOpen] = useState(false)

	useEffect(() => {
		log(`the search button is in the server list (under ${rowUnder})`)
		return () => clearExtra()
	}, [])

	return (
		<View style={styles.holder} onLayout={event => setExtra(event.nativeEvent.layout.height)}>
			<Design.IconButton
				accessibilityLabel="Search everywhere"
				variant="secondary"
				size="md"
				icon={getAssetIdByName('MagnifyingGlassIcon')}
				onPress={() => setOpen(true)}
			/>
			<SearchSheet open={open} onClose={() => setOpen(false)} />
		</View>
	)
}

/** Carries the kind from the list down to the row component. */
const carriers = new WeakMap<Any, Any>()

function carryKind(type: Any): Any {
	const known = carriers.get(type)
	if (known) return known
	function Carried(props: Any): ReactNode {
		const { [KIND]: kind, ...rest } = props ?? {}
		drawing = true
		try {
			return (
				<Kind.Provider value={kind ?? null}>
					{React.createElement(type, rest)}
				</Kind.Provider>
			)
		} finally {
			drawing = false
		}
	}
	Carried.displayName = `SearchEverywhereKind(${nameOf(type) || 'row'})`
	carriers.set(type, Carried)
	return Carried
}

/** One row's component, with the button under it when it is the right row. */
const buttonRows = new WeakMap<Any, Any>()

function withButton(type: Any): Any {
	const known = buttonRows.get(type)
	if (known) return known
	function Row(props: Any): ReactNode {
		const kind = React.useContext(Kind)
		drawing = true
		try {
			return (
				<>
					{React.createElement(type, props)}
					{kind ? <Entry /> : null}
				</>
			)
		} finally {
			drawing = false
		}
	}
	Row.displayName = `SearchEverywhere(${nameOf(type) || 'row'})`
	buttonRows.set(type, Row)
	return Row
}

/** The component hook: the row's wrapper becomes one that draws the button. */
function checkType(type: unknown): unknown {
	if (drawing) return type
	if (!type || (typeof type !== 'function' && typeof type !== 'object')) return type
	if (nameOf(type) !== ROW_WRAPPER) return type
	return withButton(type)
}

/** Hands a row element its kind, the way the working plugin does. */
function markRow(element: Any, kind: RowKind): Any {
	if (!element || typeof element !== 'object' || !element.props) return element
	if (typeof element.type !== 'function' && typeof element.type !== 'object') return element
	drawing = true
	try {
		const props: Any = { ...element.props, [KIND]: kind }
		if (typeof element.key === 'string') props.key = element.key
		return React.createElement(carryKind(element.type), props)
	} catch (error) {
		noteError('marking the chat row', error)
		return element
	} finally {
		drawing = false
	}
}

/** The list's render function, telling each row which row it is. */
function wrapRenderItem(original: Any): Any {
	return function (section: unknown, item: unknown, context: unknown): Any {
		if (
			context &&
			typeof context === 'object' &&
			typeof (context as Any).getSectionItemFromPosition === 'function'
		) {
			listContext = context
		}
		const element = original(section, item, context)
		if (typeof item !== 'number') return element
		const kind = kindOf(section, item)
		if (!kind || !holdsButton(section, item)) return element
		rowUnder = kind
		return markRow(element, kind)
	}
}

/** The list's row height, grown by the button on the row it belongs under. */
function wrapItemSize(original: Any): Any {
	let cached: { original: Any; generation: number; fn: Any } | undefined
	return function (section: unknown, item: unknown): number {
		if (cached && cached.original === original && cached.generation === generation) {
			return cached.fn(section, item)
		}
		const fn = function (at: unknown, index: unknown): number {
			const size = original(at, index)
			const measured = typeof size === 'number' ? size : 0
			return holdsButton(at, index) ? measured + extra : measured
		}
		cached = { original, generation, fn }
		return fn(section, item)
	}
}

/** The props hook: the server list, recognised and given back wrapped. */
function checkProps(props: unknown): unknown {
	if (drawing) return props
	if (!props || typeof props !== 'object') return props
	const holder = props as Any

	if (typeof holder.nativeID !== 'string') return props
	if (!holder.nativeID.startsWith(LIST_ID) || !Array.isArray(holder.sections)) {
		if (holder.nativeID.includes('guild') && !seenIds.has(holder.nativeID)) {
			seenIds.add(holder.nativeID)
			log(`saw a list called "${holder.nativeID}"`)
		}
		return props
	}

	favorites = favoritesRow(holder.sections)
	if (!foundList) {
		foundList = true
		log(`the server list was found (${holder.nativeID})`)
	}

	// React 19 hands the ref over as an ordinary prop; older trees keep it on the
	// element, so both are looked at.
	const ref = holder.ref
	if (ref && typeof ref === 'object' && 'current' in ref) listRef = ref

	const renderItem = typeof holder.renderItem === 'function' ? holder.renderItem : undefined
	const itemSize = typeof holder.itemSize === 'function' ? holder.itemSize : undefined
	if (!renderItem && !itemSize) return props

	const next: Any = { ...holder }
	if (renderItem) next.renderItem = wrapRenderItem(renderItem)
	if (itemSize) next.itemSize = wrapItemSize(itemSize)
	return next
}

/** Puts the button in the server list. */
export function patchEntry(cleanup: (fn: () => unknown) => unknown): void {
	try {
		// jsx(component, props, key): the component decides whether a row is ours,
		// the props whether a list is.
		const componentHook = (args: unknown[]): unknown[] => {
			args[0] = checkType(args[0])
			return args
		}
		const propsHook = (args: unknown[]): unknown[] => {
			if (args.length > 1) args[1] = checkProps(args[1])
			return args
		}
		cleanup(before(ReactJSXRuntime as Any, 'jsx', componentHook))
		cleanup(before(ReactJSXRuntime as Any, 'jsxs', componentHook))
		cleanup(before(ReactJSXRuntime as Any, 'jsx', propsHook))
		cleanup(before(ReactJSXRuntime as Any, 'jsxs', propsHook))
		log('the server list is watched for the chat row')

		// A list this plugin cannot find leaves him with no way in at all, so it
		// says so in the log instead of looking like a plugin that did nothing.
		const timer = setTimeout(() => {
			if (!foundList) log('the server list was not found on this build')
		}, 6000)
		cleanup(() => clearTimeout(timer))
	} catch (error) {
		noteError('entry lookup', error)
	}
}

const styles = StyleSheet.create({
	holder: {
		alignItems: 'center',
		marginTop: MARGIN_TOP,
		marginBottom: MARGIN_BOTTOM,
	},
})
