/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { before, instead } from '@valenced/patcher'
import { cloneElement, createElement } from 'react'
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

function close(key: unknown): void {
	try {
		;(ActionSheetActionCreators as Any).hideActionSheet?.(
			typeof key === 'string' ? key : undefined,
		)
	} catch (error) {
		noteError('hide sheet', error)
	}
}

/** The five rows, drawn with the same row component the menu uses. */
function ourRows(Row: Any): Any[] {
	if (!current) return []
	const on = settings()
	const colours = coloursOf(current.userId)
	const rows: Any[] = []
	for (const item of ITEMS) {
		if (!on[item.id]) continue
		// A colour the profile does not have keeps its row, dimmed and untappable.
		const missing = item.colour ? !colours[item.colour] : false
		rows.push(
			createElement(Row as any, {
				key: `z3em99-profile-${item.id}`,
				__z3em99: true,
				label: item.label,
				...(missing
					? { disabled: true, subLabel: 'Not set on this profile' }
					: {
							onPress: () => {
								close(current?.key)
								item.run(current?.userId ?? '')
							},
						}),
			} as any),
		)
	}
	return rows
}

let everInserted = false
/** The row component the menu draws with, kept so the dump can mark rows. */
let rowType: Any | null = null
/** True once the component that owns the rows has been wrapped. */
let contentPatched = false

/** The element for memo(UserProfileContent), which is what draws the menu's rows. */
function findContentElement(node: unknown, depth = 0): Any | null {
	if (depth > 60) return null
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findContentElement(child, depth + 1)
			if (found) return found
		}
		return null
	}
	if (!isElement(node)) return null
	const type = (node as Any).type
	const inner = type && typeof type === 'object' ? (type.type ?? type.render) : type
	const name = typeof inner === 'function' ? inner.displayName || inner.name : ''
	if (name === 'UserProfileContent') return node as Any
	const kids = ((node as Any).props as Any)?.children
	return kids === undefined ? null : findContentElement(kids, depth + 1)
}

/** The words a node shows, flattened and case-folded for matching. */
function rowText(node: unknown): string {
	return textOf(node).replace(/\s+/g, ' ').trim().toLowerCase()
}

function isRowLike(node: unknown): boolean {
	if (!isElement(node)) return false
	const props = ((node as Any).props as Any) ?? {}
	return typeof props.onPress === 'function' || typeof props.label === 'string'
}

/**
 * Puts the five rows into the array of rows the content returns, immediately above
 * the Ignore row, or at the top of that array when there is no Ignore row.
 */
function insertInto(
	node: unknown,
	rows: Any[],
	depth = 0,
): { node: unknown; done: boolean } {
	if (depth > 60) return { node, done: false }

	if (Array.isArray(node)) {
		const ignoreAt = node.findIndex(child => rowText(child) === 'ignore')
		if (ignoreAt >= 0) {
			const copy = node.slice()
			copy.splice(ignoreAt, 0, ...rows)
			return { node: copy, done: true }
		}
		if (node.filter(isRowLike).length >= 2) {
			const firstRow = node.findIndex(isRowLike)
			const copy = node.slice()
			copy.splice(firstRow, 0, ...rows)
			return { node: copy, done: true }
		}
		for (let i = 0; i < node.length; i++) {
			const inner = insertInto(node[i], rows, depth + 1)
			if (inner.done) {
				const copy = node.slice()
				copy[i] = inner.node
				return { node: copy, done: true }
			}
		}
		return { node, done: false }
	}

	if (!isElement(node)) return { node, done: false }
	const props = ((node as Any).props as Any) ?? {}
	const kids = props.children
	if (kids === undefined) return { node, done: false }

	// A single Ignore row with no array around it.
	if (rowText(kids) === 'ignore') {
		try {
			return {
				node: cloneElement(node as any, { ...props, children: [...rows, kids] }),
				done: true,
			}
		} catch (error) {
			noteError('insert rows', error)
			return { node, done: false }
		}
	}

	const inner = insertInto(kids, rows, depth + 1)
	if (!inner.done) return { node, done: false }
	try {
		return {
			node: cloneElement(node as any, { ...props, children: inner.node }),
			done: true,
		}
	} catch (error) {
		noteError('insert rows', error)
		return { node, done: false }
	}
}

/** Wraps what the content returns, so the rows can go into its own tree. */
function contentRender(this: unknown, args: Any[], original: Any): Any {
	const tree = Reflect.apply(original as Function, this, args)
	try {
		if (current && Date.now() - lastOpenAt < 120000) {
			const Row = (Design as Any)?.ActionSheetRow
			if (typeof Row === 'function') {
				const rows = ourRows(Row)
				if (rows.length > 0) {
					const result = insertInto(tree, rows)
					if (result.done) {
						everInserted = true
						log(`menu rows: ${rows.length} inserted above the Ignore row`)
						return result.node
					}
				}
			}
		}
	} catch (error) {
		noteError('profile content render', error)
	}

	try {
		if (!dumped) {
			dumped = true
			rowType = (Design as Any)?.ActionSheetRow ?? null
			dumpTree(tree)
		}
	} catch (error) {
		noteError('profile content dump', error)
	}
	return tree
}

/**
 * Wraps memo(UserProfileContent) itself. The menu's rows are built inside its own
 * render, so that is the only place they can be reached: not the sheet's tree, and
 * not the row component (1.0.9 proved the rows never pass through ActionSheetRow).
 */
function patchContent(
	tree: unknown,
	cleanup: (fn: () => unknown) => unknown,
): boolean {
	if (contentPatched) return true
	const element = findContentElement(tree)
	if (!element) return false
	const type = element.type as Any
	try {
		if (type && typeof type === 'object' && typeof type.type === 'function') {
			cleanup(patchInstead(type, 'type', contentRender))
			contentPatched = true
			log('profile content: wrapped memo(UserProfileContent)')
			return true
		}
		if (type && typeof type === 'object' && typeof type.render === 'function') {
			cleanup(patchInstead(type, 'render', contentRender))
			contentPatched = true
			log('profile content: wrapped forwardRef(UserProfileContent)')
			return true
		}
	} catch (error) {
		noteError('profile content patch', error)
	}
	log('profile content: no component shape to wrap, dumping its tree instead')
	return false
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
		if (rowType && (node as Any).type === rowType) bits.push('ROW')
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
/** When the menu last opened, so the row wrapper only fires inside it. */
let lastOpenAt = 0
/** The sheet module already wrapped, so it is only ever patched once. */
let wrapped: Any | null = null

/** Wraps the sheet's own render, whichever shape the module came in. */
function patchSheet(module: Any, cleanup: (fn: () => unknown) => unknown): void {
	if (!module || wrapped === module) return

	const owner = module?.default
	const render = function (this: unknown, args: Any[], original: Any) {
		const tree = Reflect.apply(original as Function, this, args)
		try {
			// The rows are not in this tree; this only reaches the component that owns them.
			if (!patchContent(tree, cleanup) && !dumped) {
				dumped = true
				rowType = (Design as Any)?.ActionSheetRow ?? null
				dumpTree(tree)
			}
		} catch (error) {
			noteError('menu render', error)
		}
		return tree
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
				lastOpenAt = Date.now()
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
