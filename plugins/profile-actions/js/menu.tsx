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

/** The words a row shows, however the row carries them. */
function labelOf(node: Any): string | undefined {
	const props = node?.props
	if (!props) return undefined
	if (typeof props.label === 'string') return props.label
	const first = Array.isArray(props.children) ? props.children[0] : props.children
	if (typeof first === 'string') return first
	if (isElement(first) && typeof (first.props as Any)?.children === 'string') {
		return (first.props as Any).children
	}
	return undefined
}

interface Slot {
	parent: Any[]
	index: number
	label: string
}

/** Every row in the tree, with the list it sits in. */
function collectRows(tree: unknown): Slot[] {
	const found: Slot[] = []

	const visit = (node: unknown, depth: number): void => {
		if (depth > 40 || !isElement(node)) return
		const children = (node.props as Any).children

		if (Array.isArray(children)) {
			children.forEach((child: unknown, index: number) => {
				if (!isElement(child)) return
				const label = labelOf(child)
				if (label) found.push({ parent: children, index, label })
			})
			for (const child of children) visit(child, depth + 1)
			return
		}

		visit(children, depth + 1)
	}

	visit(tree, 0)
	return found
}

/** The list that holds the menu's own rows: the one with the most named rows. */
function mainList(rows: Slot[]): Slot[] {
	const byParent = new Map<Any[], Slot[]>()
	for (const row of rows) {
		const list = byParent.get(row.parent) ?? []
		list.push(row)
		byParent.set(row.parent, list)
	}
	let best: Slot[] = []
	for (const list of byParent.values()) {
		if (list.length > best.length) best = list
	}
	return best.sort((a, b) => a.index - b.index)
}

const same = (label: string, wanted: string): boolean =>
	label.trim().toLowerCase() === wanted.toLowerCase()

/** Drops the rows into the menu, after Permissions where it can find it. */
function inject(tree: Any, userId: string, key: unknown): Any {
	try {
		const rows = mainList(collectRows(tree))
		if (rows.length < 3) {
			const seen = rows.map(row => row.label).slice(0, 12).join(' | ')
			log(
				`menu rows: only ${rows.length} named rows found, nothing added${seen ? ` (${seen})` : ''}`,
			)
			return tree
		}

		const permissions = rows.find(row => same(row.label, 'Permissions'))
		const ignore = rows.find(row => same(row.label, 'Ignore'))
		const last = rows[rows.length - 1]

		let anchor: Slot
		let at: number
		let how: string

		if (permissions) {
			anchor = permissions
			at = permissions.index + 1
			how = 'after Permissions'
		} else if (ignore) {
			anchor = ignore
			at = ignore.index
			how = 'before Ignore'
		} else {
			// Nothing matched: sit just above the last three rows, which are the
			// ones Discord keeps for Ignore, Block and Report.
			anchor = last
			at = Math.max(0, last.parent.length - 3)
			how = 'above the last three rows'
		}

		const built = rowsFor(anchor.parent[anchor.index], userId, key)
		if (built.length === 0) {
			log('menu rows: every row is switched off in settings')
			return tree
		}

		anchor.parent.splice(at, 0, ...built)
		log(`menu rows: ${built.length} added ${how}`)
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
