/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The way in: a button in the server list, directly under the chat icon.
 *
 * The server list is a fast list of measured rows, so a button cannot simply be
 * dropped into it: the row it sits under would be too short and the next server
 * would be drawn over it. The row is therefore grown by the button's own height,
 * the way Read All Notifications (dev.nexza.read-all-notifications, by unalivin
 * and kemo) puts its row under the same icon, and the list is told to measure
 * itself again when that height changes.
 *
 * The list gives every row through a render function, and that is where a row
 * can be marked as the chat row; the row component itself then draws the button
 * under it. Both are reached by wrapping the elements the app creates, so the
 * plugin keeps working when the list's own components are renamed.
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
/** The server list's own id: the only list this plugin touches. */
const LIST_ID = 'guilds-bar'
/** The chat row is the first item of the first section. */
const CHAT_ROW = { section: 0, item: 0 }
/** The button's own margins, above and below it. */
const MARGIN_TOP = 6
const MARGIN_BOTTOM = 2

/** Marks the rows our button belongs under. */
const RowKind = React.createContext<string | null>(null)

/** True while this plugin is drawing, so the wrapper never wraps its own work. */
let drawing = false

/** The height our button adds to the chat row, and the list that must remeasure. */
let extra = 0
let listRef: Any = undefined
let saidAboutList = false

function nameOf(value: unknown, depth = 0): string {
	if (depth > 4) return ''
	if (typeof value === 'string') return value
	if (!value || (typeof value !== 'function' && typeof value !== 'object')) return ''
	const holder = value as { displayName?: unknown; name?: unknown; type?: unknown }
	if (typeof holder.displayName === 'string' && holder.displayName) return holder.displayName
	if (typeof holder.name === 'string' && holder.name) return holder.name
	return nameOf(holder.type, depth + 1)
}

/** Asks the list to measure itself again after the button's height changed. */
function remeasure(): void {
	const holder = listRef?.current ?? listRef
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

/** The button's height, kept for the chat row's own measurement. */
function setExtra(height: number): void {
	if (!Number.isFinite(height) || height <= 0) return
	if (Math.abs(height - extra) < 0.5) return
	extra = height
	remeasure()
}

function clearExtra(): void {
	if (extra === 0) return
	extra = 0
	remeasure()
}

/** The button, and the sheet it opens. */
function Entry(): ReactElement {
	const [open, setOpen] = useState(false)

	useEffect(() => {
		log('the search button is in the server list')
		return () => clearExtra()
	}, [])

	return (
		<View
			style={styles.holder}
			onLayout={event => setExtra(event.nativeEvent.layout.height)}
		>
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

/** One row's component, with the button under it when it is the chat row. */
function withButton(component: Any): Any {
	function Row(props: Any): ReactNode {
		const kind = React.useContext(RowKind)
		drawing = true
		try {
			return (
				<>
					{React.createElement(component, props)}
					{kind === 'chat' ? <Entry /> : null}
				</>
			)
		} finally {
			drawing = false
		}
	}
	Row.displayName = `SearchEverywhere(${nameOf(component) || 'row'})`
	return Row
}

/** Marks one element as the chat row, so the row component draws the button. */
function markAsChat(element: Any): Any {
	if (!element || typeof element !== 'object' || !element.props) return element
	if (typeof element.type !== 'function' && typeof element.type !== 'object') return element
	drawing = true
	try {
		return <RowKind.Provider value="chat">{element}</RowKind.Provider>
	} catch (error) {
		noteError('marking the chat row', error)
		return element
	} finally {
		drawing = false
	}
}

/** Row components are wrapped once each, not on every draw. */
const wrapped = new WeakMap<Any, Any>()

function wrapRowType(type: Any): Any {
	if (nameOf(type) !== ROW_WRAPPER) return type
	const known = wrapped.get(type)
	if (known) return known
	const made = withButton(type)
	wrapped.set(type, made)
	return made
}

/** The list's render function, marking the chat row as it goes. */
function wrapRenderItem(original: Any): Any {
	return function (section: unknown, item: unknown, extraArg: unknown): Any {
		// The list hands itself over here, which is how it is remeasured later.
		if (extraArg && typeof extraArg === 'object' && 'getSectionItemFromPosition' in extraArg) {
			if (!saidAboutList) {
				saidAboutList = true
				log('the server list was found')
			}
		}
		const element = original(section, item, extraArg)
		if (section !== CHAT_ROW.section || item !== CHAT_ROW.item) return element
		return markAsChat(element)
	}
}

/** The list's row height, grown by the button on the chat row. */
function wrapItemSize(original: Any): Any {
	return function (section: unknown, item: unknown): number {
		const size = original(section, item)
		const measured = typeof size === 'number' ? size : 0
		if (section !== CHAT_ROW.section || item !== CHAT_ROW.item) return measured
		return measured + extra
	}
}

/** One element on its way into the tree: the list, a row, or nothing to do. */
function intercept(element: Any): Any {
	if (drawing) return element
	if (!element || typeof element !== 'object') return element
	const props = element.props
	if (!props || typeof props !== 'object') return element

	try {
		if (
			typeof props.nativeID === 'string' &&
			props.nativeID.startsWith(LIST_ID) &&
			Array.isArray(props.sections)
		) {
			const list = element
			// React 19 hands the ref over as an ordinary prop; older trees keep it
			// on the element itself, so both are looked at.
			const ref = (props as Any).ref ?? list.ref
			if (ref && typeof ref === 'object') listRef = ref
			const next: Any = { ...list, props: { ...props } }
			if (typeof props.renderItem === 'function') {
				next.props.renderItem = wrapRenderItem(props.renderItem)
			}
			if (typeof props.itemSize === 'function') {
				next.props.itemSize = wrapItemSize(props.itemSize)
			}
			return next
		}

		const type = wrapRowType(element.type)
		if (type === element.type) return element
		drawing = true
		try {
			const next: Any = { ...element, type }
			if (typeof element.key === 'string') next.key = element.key
			return next
		} finally {
			drawing = false
		}
	} catch (error) {
		noteError('server list', error)
		return element
	}
}

/** Puts the button in the server list. */
export function patchEntry(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const hook = (args: unknown[]): unknown[] => {
			args[0] = intercept(args[0])
			return args
		}
		cleanup(before(ReactJSXRuntime as Any, 'jsx', hook))
		cleanup(before(ReactJSXRuntime as Any, 'jsxs', hook))
		log('the server list is watched for the chat row')

		// A list this plugin cannot find leaves him with no way in at all, so it
		// says so in the log instead of looking like a plugin that did nothing.
		const timer = setTimeout(() => {
			if (!saidAboutList) log('the server list was not found on this build')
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
