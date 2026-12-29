/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * "Show all badges": Discord draws the first six badges and puts the rest behind a count. The element that draws them
 * is a component, ProfileBadgeRows, not a host view: the container we rewrote before only held that component and two
 * other rows, which is why nothing changed on screen.
 *
 * The component is wrapped once and only once. It is identified first by the element that draws it, which hands its
 * component over, and only then by name. Once it is wrapped that is final: nothing looks for it again, so a second
 * search can never report it missing and a wrapped row can never be put back by mistake.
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

let cleanupRef: ((undo: () => void) => void) | undefined
let placed: { holder: Any; key: string; original: Any } | undefined
let captured: Any = undefined
let said = ''

/** Whether an element draws one of our badges */
function isBadgeElement(value: Any): boolean {
	if (!value || typeof value !== 'object' || !value.props || typeof value.props !== 'object') return false
	const props = value.props
	const id = props.id ?? props.badge_id ?? props.badge?.id
	if (typeof id === 'string' && id.startsWith('cp_')) return true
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

/** Every module, by a filter the finder accepts: one that asks for a single, very common export */
function eachModule(run: (exports: Any) => void): void {
	for (const prop of ['default', 'ProfileBadgeRows']) {
		try {
			for (const [exports] of lookupModules(withProps(prop)) as unknown as Array<[Any, number]>) {
				run(exports)
			}
		} catch (error) {
			noteError(`badge rows: scan ${prop}`, error)
		}
	}
}

/** The module a given function lives in, found by the reference itself */
function findReference(component: Any): { holder: Any; key: string } | undefined {
	let found: { holder: Any; key: string } | undefined
	eachModule(exports => {
		if (found) return
		if (exports === component) {
			found = { holder: exports as Any, key: '' }
			return
		}
		for (const holder of [exports, exports?.default]) {
			if (!holder || typeof holder !== 'object') continue
			for (const key of Object.keys(holder)) {
				if ((holder as Any)[key] === component) {
					found = { holder: holder as Any, key }
					return
				}
			}
		}
	})
	return found
}

/** The component, by the name it carries on this build */
function findByName(): { holder: Any; key: string; component: Any } | undefined {
	let found: { holder: Any; key: string; component: Any } | undefined
	eachModule(exports => {
		if (found) return
		if (typeof exports === 'function' && exports.name === 'ProfileBadgeRows') {
			found = { holder: exports, key: '', component: exports }
			return
		}
		for (const holder of [exports, exports?.default]) {
			if (!holder || typeof holder !== 'object') continue
			for (const key of Object.keys(holder)) {
				const value = (holder as Any)[key]
				if (typeof value === 'function' && (value.name === 'ProfileBadgeRows' || value.displayName === 'ProfileBadgeRows')) {
					found = { holder: holder as Any, key, component: value }
					return
				}
				if (value && typeof value === 'object' && typeof value.type === 'function'
					&& (value.type.name === 'ProfileBadgeRows' || value.type.displayName === 'ProfileBadgeRows')) {
					const inner = value.type
					found = { holder: holder as Any, key, component: function (this: Any, props: Any) { return inner(props) } }
					return
				}
			}
		}
	})
	return found
}

function place(at: { holder: Any; key: string }, component: Any, how: string): void {
	if (placed) return
	const wrapper = function ProfileBadgeRowsWrapped(this: Any, props: Any) {
		const element = component.call(this, props)
		try {
			if (settings().showAllBadges !== true) return element
			const done = rewrite(element)
			if (!done) {
				say('badge rows: left alone, the element holds no list of badges')
				return element
			}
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
		if (at.key) (at.holder as Any)[at.key] = wrapper
		placed = { holder: at.holder, key: at.key, original: component }
		try {
			cleanupRef?.(() => {
				try {
					if (at.key) (at.holder as Any)[at.key] = component
				} catch {
					// A component that cannot be put back stays wrapped until the app restarts.
				}
			})
		} catch (error) {
			noteError('badge rows: cleanup', error)
		}
		log(`badge rows: the row component is wrapped, found by ${how}`)
	} catch (error) {
		noteError('badge rows: wrap', error)
		say('badge rows: left alone, the component could not be wrapped')
	}
}

/** Tries once. Once placed, nothing is looked for again. */
function tryPlace(): void {
	if (placed || !cleanupRef) return
	if (captured) {
		const at = findReference(captured)
		if (at) {
			place(at, captured, 'the element that draws it')
			return
		}
	}
	const named = findByName()
	if (named) place({ holder: named.holder, key: named.key }, named.component, 'its name')
}

/** Called from the element rewrite when an element carries badges and catalogBadges together: that is the row */
export function noteBadgeRowsComponent(component: Any): void {
	if (!component || typeof component !== 'function') return
	captured = component
	tryPlace()
}

export function installBadgeRows(cleanup: (undo: () => void) => void): void {
	cleanupRef = cleanup
	tryPlace()
	// The registry fills after the plugin starts, and the element that draws the row shows itself when it first draws
	let tries = 0
	const timer = setInterval(() => {
		if (placed) {
			clearInterval(timer)
			return
		}
		tries++
		if (tries > 15) {
			clearInterval(timer)
			say('badge rows: not found, the row keeps Discord\'s six')
			return
		}
		tryPlace()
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

/**
 * A bounded walk of the registry that only reports where a badge row component could be: its module id, the export
 * key and the function's name. Nothing is wrapped here. A module that is too big to look through is skipped, and the
 * report stops at ten lines.
 */
export function searchBadgeRows(): void {
	const hits: string[] = []
	try {
		// The first pass asks for nothing, which is the one filter that matches every module; the second is a fallback
		const passes: Array<() => Iterable<[Any, number]>> = [
			() => lookupModules(withProps()) as unknown as Iterable<[Any, number]>,
			() => lookupModules(withProps('default')) as unknown as Iterable<[Any, number]>,
		]
		for (const pass of passes) {
			for (const [exports, id] of pass()) {
			if (hits.length >= 10) break
			try {
				if (!exports || (typeof exports !== 'object' && typeof exports !== 'function')) continue
				const keys = typeof exports === 'function' ? [''] : Object.keys(exports)
				// A module with hundreds of exports is a namespace, not the row's own module
				if (keys.length > 200) continue
				for (const key of keys) {
					if (hits.length >= 10) break
					const value = key ? (exports as Any)[key] : exports
					if (typeof value !== 'function') continue
					const name = String(value.name ?? '')
					let source = ''
					try {
						source = Function.prototype.toString.call(value).slice(0, 4000)
					} catch {
						source = ''
					}
					if (/BadgeRow|ProfileBadge/.test(name) || source.includes('ProfileBadgeRows')) {
						hits.push(`module ${id} key ${key} name ${name || 'anonymous'}`)
					}
				}
			} catch {
				// One module that cannot be read says nothing about the rest.
			}
			}
			if (hits.length) break
		}
	} catch (error) {
		noteError('badge search', error)
	}
	if (hits.length) {
		for (const hit of hits) log(`badge search: ${hit}`)
		log(`badge search: ${hits.length} candidate(s), nothing wrapped in this build`)
	} else {
		log('badge search: no candidate in the registry, nothing wrapped in this build')
	}
}
