/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { before, instead } from '@valenced/patcher'
import { createElement } from 'react'
import {
	avatarUrl,
	bannerUrl,
	factsFor,
	factsNow,
	hexColor,
	saveImage,
	userById,
} from './actions'
import { copy, log, noteError, toast } from './log'
import { settings } from './store'
import type { Settings } from './store'
import type { SaveRoute } from './actions'

type Any = Record<string, any>

/** The patcher's typings want the exact shape of each target; these are looked up at runtime. */
const patchBefore = before as unknown as (target: Any, key: string, fn: Any) => any
const patchInstead = instead as unknown as (target: Any, key: string, fn: Any) => any

/** The rows our five go above. The first one found is the anchor. */
const ANCHORS = ['Ignore', 'Block', 'Report App']

interface Item {
	id: keyof Settings
	label: string
	/** The colour this row copies, when it is one of the colour rows. */
	colour?: 'banner' | 'primary' | 'accent'
	run(userId: string): void
}

function say(route: SaveRoute, what: string): void {
	if (route === 'gallery' || route === 'discord') {
		toast(`${what} saved to your gallery`)
	} else if (route === 'share') {
		toast(`${what} is ready to save`)
	}
}

/** Which colours this profile actually has, as hex, so a row can be dimmed. */
function coloursOf(userId: string): Record<string, string | undefined> {
	const facts = factsNow(userId)
	return {
		banner: hexColor(facts.accent ?? facts.themeColors[0]),
		primary: hexColor(facts.themeColors[0] ?? facts.accent),
		accent: hexColor(facts.themeColors[1] ?? facts.accent),
	}
}

async function savePicture(userId: string): Promise<void> {
	const user = userById(userId) ?? {}
	say(
		await saveImage(avatarUrl(userId, user), `profile-picture-${userId}`),
		'Profile picture',
	)
}

async function saveBanner(userId: string): Promise<void> {
	const facts = await factsFor(userId)
	if (!facts.banner) {
		toast('This profile has no banner')
		return
	}
	say(
		await saveImage(bannerUrl(userId, facts.banner), `profile-banner-${userId}`),
		'Profile banner',
	)
}

async function copyColour(
	userId: string,
	which: 'banner' | 'primary' | 'accent',
): Promise<void> {
	const facts = await factsFor(userId)
	const primary = facts.themeColors[0] ?? facts.accent
	const accent = facts.themeColors[1] ?? facts.accent
	const value =
		which === 'banner'
			? (facts.accent ?? facts.themeColors[0])
			: which === 'primary'
				? primary
				: accent
	const hex = hexColor(value)
	if (!hex) {
		toast('This profile has no colour set')
		return
	}
	log(`${which} colour ${hex}`)
	copy(hex, `${hex} copied`)
}

const ITEMS: Item[] = [
	{
		id: 'picture',
		label: 'Save Profile Picture',
		run: userId => void savePicture(userId),
	},
	{
		id: 'banner',
		label: 'Save Profile Banner',
		run: userId => void saveBanner(userId),
	},
	{
		id: 'bannerColor',
		label: 'Copy Banner Color',
		colour: 'banner',
		run: userId => void copyColour(userId, 'banner'),
	},
	{
		id: 'primaryTheme',
		label: 'Copy Primary Profile Theme',
		colour: 'primary',
		run: userId => void copyColour(userId, 'primary'),
	},
	{
		id: 'accentTheme',
		label: 'Copy Accent Profile Theme',
		colour: 'accent',
		run: userId => void copyColour(userId, 'accent'),
	},
]

function isElement(node: unknown): node is Any {
	const candidate = node as { $$typeof?: unknown; props?: unknown } | null
	return (
		typeof candidate === 'object' &&
		candidate !== null &&
		candidate.$$typeof !== undefined &&
		typeof candidate.props === 'object'
	)
}

function close(key: unknown): void {
	try {
		;(ActionSheetActionCreators as Any).hideActionSheet?.(
			typeof key === 'string' ? key : undefined,
		)
	} catch (error) {
		noteError('hide sheet', error)
	}
}

/** The five rows, built with Discord's own row component so they match. */
function rowsFor(anchor: Any, userId: string, key: unknown): Any[] {
	const on = settings()
	const colours = coloursOf(userId)
	const rows: Any[] = []
	for (const item of ITEMS) {
		if (!on[item.id]) continue
		// A colour the profile does not have keeps its row, dimmed and untappable.
		const missing = item.colour ? !colours[item.colour] : false
		rows.push(
			createElement(anchor.type, {
				key: `z3em99-profile-${item.id}`,
				label: item.label,
				...(missing
					? { disabled: true, subLabel: 'Not set on this profile' }
					: {
							onPress: () => {
								close(key)
								item.run(userId)
							},
						}),
			}),
		)
	}
	return rows
}

/** A row is anything the sheet gives a press handler or a label to. */
function rowish(node: unknown): node is Any {
	if (!isElement(node)) return false
	const props = (node as Any).props as Any
	if (!props) return false
	return (
		typeof props.onPress === 'function' ||
		typeof props.label === 'string' ||
		typeof props.action === 'function' ||
		props.disabled !== undefined
	)
}

interface Group {
	parent: Any[]
	rows: number
	first: Any
}

/** Every list in the sheet that is made of rows, in the order it is drawn. */
function rowGroups(tree: unknown): Group[] {
	const found: Group[] = []

	const visit = (node: unknown, depth: number): void => {
		if (depth > 40 || !isElement(node)) return
		const children = (node.props as Any).children

		if (Array.isArray(children)) {
			const rows = children.filter(rowish)
			if (rows.length >= 3) {
				found.push({ parent: children, rows: rows.length, first: rows[0] })
			}
			for (const child of children) visit(child, depth + 1)
			return
		}

		visit(children, depth + 1)
	}

	visit(tree, 0)
	return found
}

/** How much of the menu is written to the log: enough to see its shape, not a flood. */
const DUMP_LINES = 60
const DUMP_DEPTH = 7
let dumped = false

function typeName(node: Any): string {
	const type = node?.type
	if (typeof type === 'string') return type
	if (typeof type === 'function') {
		return type.displayName || type.name || 'anonymous'
	}
	if (type && typeof type === 'object') {
		const inner =
			(type as Any).displayName ??
			(type as Any).type?.name ??
			(type as Any).render?.name ??
			'wrapped'
		return `memo(${inner})`
	}
	return String(type)
}

/** One line per node: what it is, what identifies it, how many children it has. */
function dumpTree(tree: unknown): void {
	if (dumped) return
	dumped = true
	const lines: string[] = []

	const walk = (node: unknown, depth: number): void => {
		if (lines.length >= DUMP_LINES) return
		const pad = '  '.repeat(depth)

		if (Array.isArray(node)) {
			lines.push(`${pad}[${node.length} children]`)
			if (depth < DUMP_DEPTH) for (const child of node) walk(child, depth + 1)
			return
		}

		if (typeof node === 'string' || typeof node === 'number') {
			const text = String(node).replace(/\s+/g, ' ').slice(0, 40)
			if (text.trim()) lines.push(`${pad}text "${text}"`)
			return
		}

		if (!isElement(node)) return
		const props = (node.props as Any) ?? {}
		const bits: string[] = [typeName(node)]
		if (typeof props.label === 'string') bits.push(`label="${props.label}"`)
		if (typeof props.onPress === 'function') bits.push('onPress')
		if (typeof props.action === 'function') bits.push('action')
		if (props.disabled !== undefined) bits.push(`disabled=${String(props.disabled)}`)
		if (props.variant !== undefined) bits.push(`variant=${String(props.variant)}`)
		if (props.header !== undefined) bits.push('header')
		if (props.title !== undefined) bits.push('title')

		const kids = props.children
		if (Array.isArray(kids)) bits.push(`children=${kids.length}`)
		else if (typeof kids === 'function') bits.push('children=fn')
		else if (isElement(kids)) bits.push('children=1')
		else if (typeof kids === 'string') {
			const text = kids.replace(/\s+/g, ' ').slice(0, 30)
			if (text.trim()) bits.push(`text="${text}"`)
		}

		lines.push(`${pad}${bits.join(' ')}`)
		if (depth < DUMP_DEPTH) walk(kids, depth + 1)
	}

	try {
		walk(tree, 0)
		log('menu tree:')
		for (const line of lines) log(line)
		if (lines.length >= DUMP_LINES) log('menu tree: cut short')
	} catch (error) {
		noteError('menu tree', error)
	}
}

/**
 * Puts the rows at the very top of the menu. The list is picked by its shape,
 * never by the words in it, so no row of Discord's has to be found first.
 */
function inject(tree: Any, userId: string, key: unknown): Any {
	try {
		dumpTree(tree)
		const groups = rowGroups(tree)
		if (groups.length === 0) {
			log('menu rows: no list of rows found, nothing added')
			return tree
		}

		const group = groups[0]
		const built = rowsFor(group.first, userId, key)
		if (built.length === 0) {
			log('menu rows: every row is switched off in settings')
			return tree
		}

		group.parent.splice(0, 0, ...built)
		log(`menu rows: ${built.length} added at the top of a list of ${group.rows}`)
	} catch (error) {
		noteError('menu rows', error)
	}
	return tree
}

/** The profile whose menu is on screen right now. */
let current: { userId: string; key: unknown } | null = null
/** The sheet module already wrapped, so it is only ever patched once. */
let wrapped: Any | null = null

/** Wraps the sheet's own render, whichever shape the module came in. */
function patchSheet(
	module: Any,
	cleanup: (fn: () => unknown) => unknown,
): void {
	if (!module || wrapped === module) return

	const owner = module?.default
	const render = function (this: unknown, args: Any[], original: Any) {
		const tree = Reflect.apply(original as Function, this, args)
		if (!current) return tree
		return inject(tree, current.userId, current.key)
	}

	if (typeof owner === 'function') {
		cleanup(patchInstead(module, 'default', render))
		wrapped = module
		log('profile menu found: plain render')
		return
	}

	if (typeof owner?.type === 'function') {
		cleanup(patchInstead(owner, 'type', render))
		wrapped = module
		log('profile menu found: memoised render')
		return
	}

	log('profile menu: unknown shape, nothing added')
}

/** Watches the sheet opener, and only takes the ones opened for a person. */
export function patchProfileMenu(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const watch = (args: Any[]) => {
			try {
				const [sheet, key, props] = args
				const userId = (props as Any)?.userId
				if (typeof userId !== 'string') return args
				if (typeof (sheet as Any)?.then !== 'function') return args
				current = { userId, key }
				dumped = false
				log(`profile menu opened for ${userId}`)
				;(sheet as Promise<Any>)
					.then(module => patchSheet(module, cleanup))
					.catch((error: unknown) => noteError('menu load', error))
			} catch (error) {
				noteError('menu open', error)
			}
			return args
		}
		cleanup(patchBefore(ActionSheetActionCreators as Any, 'openLazy', watch))
	} catch (error) {
		noteError('menu patch', error)
	}
}
