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
function rowsFor(row: Any, userId: string, key: unknown): Any[] {
	const on = settings()
	const colours = coloursOf(userId)
	const rows: Any[] = []
	for (const item of ITEMS) {
		if (!on[item.id]) continue
		// A colour the profile does not have keeps its row, dimmed and untappable.
		const missing = item.colour ? !colours[item.colour] : false
		rows.push(
			createElement(row.type, {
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

/** How much of the menu the log carries: enough to read, small enough to paste. */
const DUMP_LINES = 70
const DUMP_DEPTH = 8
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

/** One line per node: what it is, what it carries, how many children it has. */
function dumpTree(tree: unknown): void {
	const lines: string[] = []

	const walk = (node: unknown, depth: number): void => {
		if (lines.length >= DUMP_LINES) return
		const pad = '  '.repeat(Math.min(depth, DUMP_DEPTH))

		if (Array.isArray(node)) {
			lines.push(`${pad}[array of ${node.length}]`)
			if (depth < DUMP_DEPTH) for (const child of node) walk(child, depth + 1)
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
		if (typeof props.label === 'string') bits.push(`label="${props.label}"`)
		if (typeof props.onPress === 'function') bits.push('onPress')
		if (props.disabled !== undefined) bits.push(`disabled=${String(props.disabled)}`)
		if (props.variant !== undefined) bits.push(`variant=${String(props.variant)}`)

		const kids = props.children
		if (Array.isArray(kids)) bits.push(`kids=${kids.length}`)
		else if (typeof kids === 'function') bits.push('kids=fn')
		else if (isElement(kids)) bits.push('kids=1')
		else if (typeof kids === 'string') {
			const text = kids.replace(/\s+/g, ' ').trim()
			if (text) bits.push(`text="${text.slice(0, 30)}"`)
		}

		lines.push(`${pad}${bits.join(' ')}`)
		if (depth < DUMP_DEPTH) walk(kids, depth + 1)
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

/** The other places rows could be taken from, each answered in one line. */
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

interface Step {
	node: Any
	/** The list this node sits in, when it sits in one. */
	parent?: Any[]
	index?: number
}

/** The row the word sits in: the innermost pressable that is one of a run. */
function rowAround(stack: Step[]): Step | undefined {
	const pressable = (step: Step): boolean =>
		typeof (step.node.props as Any)?.onPress === 'function'

	const inARun = (step: Step): boolean => {
		const parent = step.parent
		if (!parent) return false
		const type = step.node.type
		const alike = parent.filter(
			(child: unknown) => isElement(child) && (child as Any).type === type,
		).length
		return alike >= 2
	}

	// A pressable row that sits among other rows of its kind: that is the row.
	for (let i = stack.length - 1; i >= 0; i -= 1) {
		if (pressable(stack[i]) && inARun(stack[i])) return stack[i]
	}
	// Otherwise anything that sits among its own kind.
	for (let i = stack.length - 1; i >= 0; i -= 1) {
		if (inARun(stack[i])) return stack[i]
	}
	// Otherwise the outermost pressable, then whatever we have.
	for (const step of stack) {
		if (pressable(step)) return step
	}
	return stack[0]
}

/**
 * Finds the row that shows the word, at any depth, by reading the text itself
 * rather than any prop name.
 */
function rowShowing(tree: unknown, wanted: string): Step | undefined {
	const stack: Step[] = []
	let found: Step | undefined

	const walk = (node: unknown): void => {
		if (found) return

		if (typeof node === 'string' || typeof node === 'number') {
			if (String(node).trim().toLowerCase() === wanted) found = rowAround(stack)
			return
		}

		if (Array.isArray(node)) {
			node.forEach((child: unknown, index: number) => {
				if (found) return
				if (isElement(child)) {
					stack.push({ node: child, parent: node, index })
					walk((child.props as Any).children)
					stack.pop()
				} else {
					walk(child)
				}
			})
			return
		}

		if (isElement(node)) walk((node.props as Any).children)
	}

	try {
		walk(tree)
	} catch (error) {
		noteError('row search', error)
	}
	return found
}

interface Group {
	parent: Any[]
	rows: number
	first: Any
}

/** Fallback: the first list of pressable rows in the menu, for the very top. */
function rowGroups(tree: unknown): Group[] {
	const found: Group[] = []

	const visit = (node: unknown, depth: number): void => {
		if (depth > 40 || !isElement(node)) return
		const children = (node.props as Any).children

		if (Array.isArray(children)) {
			const rows = children.filter(
				(child: unknown) =>
					isElement(child) &&
					typeof (child as Any).props?.onPress === 'function',
			)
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

/** Above Ignore, and at the very top when Ignore is nowhere in the menu. */
function inject(tree: Any, userId: string, key: unknown): Any {
	try {
		if (!dumped) {
			dumped = true
			dumpTree(tree)
		}

		const ignore = rowShowing(tree, 'ignore')

		if (ignore?.parent && typeof ignore.index === 'number') {
			const built = rowsFor(ignore.node, userId, key)
			if (built.length === 0) {
				log('menu rows: every row is switched off in settings')
				return tree
			}
			ignore.parent.splice(ignore.index, 0, ...built)
			log(`menu rows: ${built.length} added above Ignore`)
			return tree
		}

		const group = rowGroups(tree)[0]
		if (!group) {
			log('menu rows: no Ignore row and no list of rows, nothing added')
			return tree
		}

		const built = rowsFor(group.first, userId, key)
		if (built.length === 0) {
			log('menu rows: every row is switched off in settings')
			return tree
		}
		group.parent.splice(0, 0, ...built)
		log(`menu rows: ${built.length} added at the top, Ignore not found`)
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
				log(`menu key: ${String(key)}`)
				log(`menu props: ${Object.keys((props as Any) ?? {}).join(',') || 'none'}`)
				try {
					for (const [name, value] of Object.entries((props as Any) ?? {})) {
						if (!Array.isArray(value)) continue
						const first = (value[0] ?? {}) as Any
						log(
							`menu prop list ${name}: ${value.length} items, first has ${Object.keys(first).join(',') || 'nothing'}`,
						)
					}
				} catch (error) {
					noteError('menu props', error)
				}
				probe()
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
