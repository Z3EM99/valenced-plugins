/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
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

/** How far the search and the dump may walk before they give up on a wild tree. */
const NODE_BUDGET = 6000
const DUMP_LINES = 140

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

/** Discord's own row components, the ones the menu draws its rows with. */
function rowComponents(): Any[] {
	const design = Design as Any
	return [design?.ActionSheetRow, design?.TableRow].filter(Boolean)
}

function isRowElement(node: unknown): boolean {
	if (!isElement(node)) return false
	const type = (node as Any).type
	for (const candidate of rowComponents()) {
		if (type === candidate) return true
		if (type && typeof type === 'object') {
			if ((type as Any).type === candidate) return true
			if ((type as Any).render === candidate) return true
		}
	}
	return false
}

/** The words a row shows, read from however deep they sit inside it. */
function textOf(node: unknown, budget = { left: 400 }): string {
	if (budget.left <= 0) return ''
	budget.left -= 1

	if (typeof node === 'string' || typeof node === 'number') return String(node)
	if (Array.isArray(node)) return node.map(child => textOf(child, budget)).join(' ')
	if (!isElement(node)) return ''
	const props = (node.props as Any) ?? {}
	const parts = [textOf(props.children, budget)]
	if (typeof props.label === 'string') parts.push(props.label)
	if (typeof props.subLabel === 'string') parts.push(props.subLabel)
	return parts.join(' ')
}

interface RowList {
	parent: Any[]
	rows: Any[]
}

/** Every list in the tree that holds Discord rows, at any depth. */
function rowLists(tree: unknown): RowList[] {
	const lists: RowList[] = []
	let budget = NODE_BUDGET

	const visit = (node: unknown): void => {
		if (budget <= 0) return
		budget -= 1

		if (Array.isArray(node)) {
			const rows = node.filter(isRowElement)
			if (rows.length >= 2) lists.push({ parent: node, rows })
			for (const child of node) visit(child)
			return
		}

		if (isElement(node)) visit((node.props as Any).children)
	}

	try {
		visit(tree)
	} catch (error) {
		noteError('row search', error)
	}
	return lists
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

/** The five rows, drawn with Discord's own row component so they match. */
function rowsFor(anchor: Any, userId: string, key: unknown): Any[] {
	const on = settings()
	const colours = coloursOf(userId)
	const Row = (Design as Any)?.ActionSheetRow ?? anchor?.type
	const rows: Any[] = []
	for (const item of ITEMS) {
		if (!on[item.id]) continue
		// A colour the profile does not have keeps its row, dimmed and untappable.
		const missing = item.colour ? !colours[item.colour] : false
		rows.push(
			createElement(Row, {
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

/** Above Ignore when the menu has it, otherwise at the top of the list. */
function inject(tree: Any, userId: string, key: unknown): Any {
	try {
		const lists = rowLists(tree)
		if (lists.length === 0) {
			if (!dumped) {
				dumped = true
				dumpTree(tree)
			}
			log('menu rows: no list of rows found')
			return tree
		}

		// The menu's own list is the one with the most rows in it.
		const list = lists.reduce((best, next) =>
			next.rows.length > best.rows.length ? next : best,
		)

		const ignore = list.rows.find(row =>
			textOf(row).trim().toLowerCase().includes('ignore'),
		)

		const built = rowsFor(ignore ?? list.rows[0], userId, key)
		if (built.length === 0) {
			log('menu rows: every row is switched off in settings')
			return tree
		}

		const at = ignore ? list.parent.indexOf(ignore) : 0
		list.parent.splice(at < 0 ? 0 : at, 0, ...built)
		log(
			`menu rows: ${built.length} added ${
				ignore ? 'above Ignore' : 'at the top'
			} of a list of ${list.rows.length}`,
		)
	} catch (error) {
		noteError('menu rows', error)
	}
	return tree
}

/** How much of the menu the log carries when something looks wrong. */
let dumped = false

function typeName(node: Any): string {
	const type = node?.type
	if (typeof type === 'string') return type
	if (typeof type === 'function') return type.displayName || type.name || 'anonymous'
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

/** One line per node, as deep as the tree goes, up to a line cap. */
function dumpTree(tree: unknown): void {
	const lines: string[] = []
	let budget = NODE_BUDGET

	const walk = (node: unknown, depth: number): void => {
		if (lines.length >= DUMP_LINES || budget <= 0) return
		budget -= 1
		const pad = '  '.repeat(Math.min(depth, 24))

		if (Array.isArray(node)) {
			lines.push(`${pad}[array of ${node.length}]`)
			for (const child of node) walk(child, depth + 1)
			return
		}

		if (typeof node === 'string' || typeof node === 'number') {
			const text = String(node).replace(/\s+/g, ' ').trim()
			if (text) lines.push(`${pad}text "${text.slice(0, 40)}"`)
			return
		}

		if (node === null || node === undefined || typeof node === 'boolean') return

		if (!isElement(node)) {
			lines.push(`${pad}${typeof node}`)
			return
		}

		const props = (node.props as Any) ?? {}
		const bits: string[] = [typeName(node)]
		if (isRowElement(node)) bits.push('ROW')
		if (typeof props.label === 'string') bits.push(`label="${props.label}"`)
		if (typeof props.onPress === 'function') bits.push('onPress')
		if (props.disabled !== undefined) bits.push(`disabled=${String(props.disabled)}`)

		const kids = props.children
		if (Array.isArray(kids)) bits.push(`kids=${kids.length}`)
		else if (typeof kids === 'function') bits.push('kids=fn')
		else if (isElement(kids)) bits.push('kids=1')
		else if (typeof kids === 'string') {
			const text = kids.replace(/\s+/g, ' ').trim()
			if (text) bits.push(`text="${text.slice(0, 30)}"`)
		}

		lines.push(`${pad}${bits.join(' ')}`)
		walk(kids, depth + 1)
	}

	try {
		walk(tree, 0)
		log('===== MENU DUMP START =====')
		for (const line of lines) log(line)
		log(`===== MENU DUMP END (${lines.length} lines) =====`)
	} catch (error) {
		noteError('menu dump', error)
	}
}

/** What the app exposes that could hold the rows, answered in one line each. */
export function probe(): void {
	try {
		const design = Design as Any
		const wanted = [
			'ActionSheet',
			'ActionSheetRow',
			'ActionSheetRowGroup',
			'TableRow',
			'TableRowGroup',
			'BottomSheet',
		]
		const found = wanted
			.filter(name => design?.[name] !== undefined)
			.map(name => `${name}=${typeof design[name]}`)
		log(`probe design: ${found.length > 0 ? found.join(' ') : 'none of them'}`)
	} catch (error) {
		noteError('probe design', error)
	}

	try {
		const [module] = lookupModuleWithImportedPath(
			'modules/user_profile/native/showUserProfileActionSheet.tsx',
		) as unknown as Any[]
		log(
			`probe sheet opener: ${
				module ? `keys ${Object.keys(module).join(',')}` : 'not loaded'
			}`,
		)
	} catch (error) {
		noteError('probe opener', error)
	}
}

/** The profile whose menu is on screen right now. */
let current: { userId: string; key: unknown } | null = null
/** The sheet module already wrapped, so it is only ever patched once. */
let wrapped: Any | null = null

/** Wraps the sheet's own render, whichever shape the module came in. */
function patchSheet(module: Any, cleanup: (fn: () => unknown) => unknown): void {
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
