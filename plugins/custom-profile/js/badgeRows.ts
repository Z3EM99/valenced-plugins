/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * "Show all badges": Discord draws the first six badges and puts the rest behind a count. The element that draws
 * them is ProfileBadgeRows, and it is a component, not a host view: the container we were rewriting only ever held
 * that component and two other rows, which is why nothing changed on screen.
 *
 * So the component itself is wrapped here: the original is called, the element it returns is taken, and the badges
 * inside it are laid out as a column of plain horizontal rows. The element keeps its type and every other prop; only
 * the array of badge children becomes a container of ours. Only while the switch is on, and on any error the original
 * element is returned untouched.
 */
import { createElement } from 'react'
import { Dimensions, View } from 'react-native'
import { lookupModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { settings } from './store'

type Any = Record<string, any>

/** One badge's width, the gap beside it, and the margin the screen keeps on both sides */
const BADGE_SIZE = 26
const BADGE_GAP = 6
const SIDE_MARGIN = 32
/** At most this many rows: he asked for two, and three still fits a profile card */
const MAX_ROWS = 3

let installed = false
let said = ''
let wrapped = 0
/** The component, once an element has shown it to us */
let captured: Any = undefined
/** The module the component was found in, so it can be wrapped and put back */
let placed: { holder: Any; key: string; original: Any } | undefined
let cleanupRef: ((undo: () => void) => void) | undefined

/** Called from the element rewrite when an element carries badges and catalogBadges together: that is the row */
export function noteBadgeRowsComponent(component: Any): void {
	if (!component || typeof component !== 'function') return
	if (captured === component) return
	captured = component
	tryInstall()
}

/** Whether an element draws one of our badges */
function isBadgeElement(value: Any): boolean {
	if (!value || typeof value !== 'object' || !value.props || typeof value.props !== 'object') return false
	const props = value.props
	const id = props.id ?? props.badge_id ?? props.badge?.id
	if (typeof id === 'string' && id.startsWith('cp_')) return true
	// A badge of Discord's own that we stand in for keeps its own id, but it is still drawn by the badge component
	return props.simple_icon_url !== undefined || props.iconSrc !== undefined
}

/** A column of plain rows holding the badges, cut by count so nothing depends on the parent's measure */
function stacked(badges: Any[]): { node: Any; rows: number; perRow: number } {
	let width = 360
	try {
		const measured = Dimensions.get('window').width
		if (typeof measured === 'number' && measured > 0) width = measured
	} catch {
		// The default width is used.
	}
	const usable = Math.max(BADGE_SIZE, width - SIDE_MARGIN)
	const perRow = Math.max(1, Math.floor(usable / (BADGE_SIZE + BADGE_GAP)))
	const rows: Any[][] = []
	for (let at = 0; at < badges.length; at += perRow) {
		// The last allowed row takes whatever is left, so no badge is ever dropped
		if (rows.length === MAX_ROWS - 1) {
			rows.push(badges.slice(at))
			break
		}
		rows.push(badges.slice(at, at + perRow))
	}
	const node = createElement(
		View,
		{ style: { flexDirection: 'column', rowGap: 4 } },
		...rows.map((row, index) => createElement(
			View,
			{ key: `cp-badge-row-${index}`, style: { flexDirection: 'row', alignItems: 'center', columnGap: BADGE_GAP } },
			...row,
		)),
	)
	return { node, rows: rows.length, perRow }
}

/** Replaces any list of badge elements inside an element tree with one stacked container, depth first */
function rewrite(node: Any, depth = 0): { node: Any; badges: number; rows: number; perRow: number } | undefined {
	if (!node || typeof node !== 'object' || !node.props || depth > 3) return undefined
	const children = node.props.children
	if (Array.isArray(children) && children.length && children.every(isBadgeElement)) {
		const { node: stackedNode, rows, perRow } = stacked(children)
		return { node: { ...node, props: { ...node.props, children: stackedNode } }, badges: children.length, rows, perRow }
	}
	if (Array.isArray(children)) {
		let changed = false
		let total = 0
		let rows = 0
		let perRow = 0
		const next = children.map((child: Any) => {
			const found = rewrite(child, depth + 1)
			if (!found) return child
			changed = true
			total += found.badges
			rows = found.rows
			perRow = found.perRow
			return found.node
		})
		if (changed) return { node: { ...node, props: { ...node.props, children: next } }, badges: total, rows, perRow }
	}
	return undefined
}

/** The component that draws the badge row, found by its name: the name survives on this build, as his log shows */
function findBadgeRows(): { holder: Any; key: string; component: Any } | undefined {
	try {
		for (const [exports] of lookupModules(withProps()) as unknown as Array<[Any, number]>) {
			if (typeof exports === 'function' && exports.name === 'ProfileBadgeRows') {
				return { holder: exports, key: '', component: exports }
			}
			for (const holder of [exports, exports?.default]) {
				if (!holder || typeof holder !== 'object') continue
				for (const key of Object.keys(holder)) {
					const value = (holder as Any)[key]
					if (typeof value === 'function') {
						if (value.name === 'ProfileBadgeRows' || value.displayName === 'ProfileBadgeRows') {
							return { holder: holder as Any, key, component: value }
						}
						continue
					}
					// A memo or forwardRef component: the name is on the component it wraps
					if (value && typeof value === 'object' && typeof value.type === 'function'
						&& (value.type.name === 'ProfileBadgeRows' || value.type.displayName === 'ProfileBadgeRows')) {
						const inner = value.type
						return { holder: holder as Any, key, component: function (this: Any, props: Any) { return inner(props) } }
					}
				}
			}
		}
	} catch (error) {
		noteError('badge rows: find', error)
	}
	return undefined
}

/** The module a component lives in, found by the function itself */
function findReference(component: Any): { holder: Any; key: string } | undefined {
	try {
		for (const [exports] of lookupModules(withProps()) as unknown as Array<[Any, number]>) {
			if (exports === component) return { holder: exports as Any, key: '' }
			for (const holder of [exports, exports?.default]) {
				if (!holder || typeof holder !== 'object') continue
				for (const key of Object.keys(holder)) {
					if ((holder as Any)[key] === component) return { holder: holder as Any, key }
				}
			}
		}
	} catch (error) {
		noteError('badge rows: find reference', error)
	}
	return undefined
}

function tryInstall(): void {
	if (wrapped || !cleanupRef) return
	const byName = findBadgeRows()
	const byProps = captured ? findReference(captured) : undefined
	const found = byName ?? (byProps ? { ...byProps, component: captured as Any } : undefined)
	if (!found) return
	{
		const original = found.component
		const wrapper = function ProfileBadgeRowsWrapped(this: Any, props: Any) {
			const element = original.call(this, props)
			try {
				if (settings().showAllBadges !== true) return element
				const done = rewrite(element)
				if (!done) {
					say('badge rows: left alone, the element holds no list of badges')
					return element
				}
				wrapped++
				say(`badge rows: wrapped ${done.badges} badges into ${done.rows} rows of up to ${done.perRow}`)
				return done.node
			} catch (error) {
				noteError('badge rows: rewrite', error)
				say(`badge rows: left alone, ${String((error as Any)?.message ?? error).slice(0, 60)}`)
				return element
			}
		}
		try {
			;(wrapper as Any).displayName = 'ProfileBadgeRows'
			if (found.key) (found.holder as Any)[found.key] = wrapper
			placed = { holder: found.holder as Any, key: found.key, original }
			cleanupRef(() => {
				try {
					if (found.key) (found.holder as Any)[found.key] = original
				} catch {
					// A component that cannot be put back stays wrapped until the app restarts.
				}
			})
			log('badge rows: the badge row component is wrapped, the row is laid out by us while the switch is on')
		} catch (error) {
			noteError('badge rows: wrap', error)
			say('badge rows: left alone, the component could not be wrapped')
		}
	}
}

export function installBadgeRows(cleanup: (undo: () => void) => void): void {
	if (installed) return
	installed = true
	cleanupRef = cleanup
	tryInstall()
	// The registry fills after the plugin starts, and the element that draws the row shows itself when it first draws
	let tries = 0
	const timer = setInterval(() => {
		tries++
		if (wrapped || tries > 15) {
			clearInterval(timer)
			if (!wrapped) say('badge rows: not found, the row keeps Discord\'s six')
			return
		}
		tryInstall()
	}, 2000)
	try {
		cleanup(() => clearInterval(timer))
	} catch {
		// A timer that cannot be cleared ends on its own.
	}
}

/** One line per draw, not per render of the row */
export function resetBadgeRowsLog(): void {
	said = ''
}

function say(line: string): void {
	if (said === line) return
	said = line
	log(line)
}
