/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator } from '@valenced/modules/finders/filters'
import { before, instead } from '@valenced/patcher'
import { createElement, Fragment } from 'react'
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

/** True only for the profile menu's Ignore row, while that menu is open. */
function isIgnoreRow(props: Any): boolean {
	if (!current) return false
	if (props?.__z3em99) return false
	if (Date.now() - lastOpenAt > 120000) return false
	const text =
		typeof props?.label === 'string'
			? props.label
			: textOf(props?.children)
	return text.trim().toLowerCase() === 'ignore'
}

let installed = false
let everInserted = false
/** The row component the menu draws with, kept so the dump can mark rows. */
let rowType: Any | null = null
/** Rows written to the log for the current menu, capped so the log stays pasteable. */
let loggedRows = 0

/** Matches the module that exports one exact function. */
const exportsFunction = createFilterGenerator(
	([target]: [Any], _scope: unknown, exports: Any) => {
		if (!target) return false
		if (exports?.default === target) return true
		return Object.keys(exports ?? {}).some(key => exports[key] === target)
	},
	([target]: [Any]) => `z3em99.exports(${String(target?.name)})`,
) as unknown as (target: Any) => any

/** One line describing a row as the wrapper sees it. */
function logRow(props: Any): void {
	try {
		const names = Object.keys(props ?? {}).join(',')
		const label = typeof props?.label === 'string' ? props.label : ''
		const text = textOf(props?.children).replace(/\s+/g, ' ').trim().slice(0, 40)
		log(`row: label="${label}" text="${text}" props=[${names}]`)
	} catch (error) {
		noteError('row log', error)
	}
}

/**
 * Copies every own property of the original onto the wrapper, so its statics are
 * still there for whoever renders them. Leaving them behind is what broke Settings
 * in 1.0.8: TableRow.AssetIcon was undefined once TableRow was wrapped.
 */
function carryStatics(wrapper: Any, original: Any): void {
	const skip = new Set(['name', 'length', 'prototype', 'arguments', 'caller', 'callee'])
	const keys: (string | symbol)[] = [
		...Object.getOwnPropertyNames(original),
		...Object.getOwnPropertySymbols(original),
	]
	for (const key of keys) {
		if (typeof key === 'string' && skip.has(key)) continue
		try {
			const descriptor = Object.getOwnPropertyDescriptor(original, key)
			if (descriptor) Object.defineProperty(wrapper, key, descriptor)
		} catch (error) {
			noteError(`carry static ${String(key)}`, error)
		}
	}
}

function makeWrapper(Original: Any): Any {
	const wrapped = function (props: Any) {
		try {
			if (current && Date.now() - lastOpenAt < 120000 && loggedRows < 40) {
				loggedRows += 1
				logRow(props)
			}

			if (isIgnoreRow(props)) {
				const rows = ourRows(Original)
				if (rows.length > 0) {
					everInserted = true
					log(`menu rows: ${rows.length} inserted above the Ignore row`)
					return createElement(
						Fragment,
						null,
						...(rows as any[]),
						createElement(Original as any, props),
					)
				}
			}
		} catch (error) {
			// Nothing this wrapper does may take a screen down with it.
			noteError('row wrapper', error)
		}
		return createElement(Original as any, props)
	}
	carryStatics(wrapped as unknown as Any, Original)
	return wrapped
}

/**
 * Wraps the row components themselves. The rows of this menu are built inside
 * UserProfileContent, so they never appear in the tree above it; the only place
 * they can be reached is the row component as it renders.
 */
export function installRowWrapper(
	cleanup: (fn: () => unknown) => unknown,
): void {
	if (installed) return

	const design = Design as Any
	// Only the action-sheet row is wrapped. TableRow is Discord's settings row and
	// carries statics (TableRow.Icon, TableRow.AssetIcon, ...) that Settings renders
	// as components; wrapping it left them undefined and crashed Settings in 1.0.8.
	// It is never wrapped again.
	const original: Any = design?.ActionSheetRow
	if (typeof original !== 'function') {
		log('row wrapper: no action-sheet row to wrap')
		return
	}

	installed = true
	rowType = original
	const wrapped = makeWrapper(original)

	try {
		design.ActionSheetRow = wrapped
		if (design.ActionSheetRow === wrapped) {
			log('row wrapper: installed on the design row')
			return
		}
	} catch (error) {
		noteError('row wrapper design', error)
	}

	// The design object may be frozen; the module that exports the row may not be.
	let placed = false
	try {
		getModules(
			exportsFunction(original),
			(module: Any) => {
				for (const key of Object.keys(module ?? {})) {
					if (module[key] !== original) continue
					try {
						module[key] = wrapped
						if (module[key] === wrapped) {
							log(`row wrapper: installed on module export ${key}`)
							placed = true
						}
					} catch (error) {
						noteError(`row wrapper ${key}`, error)
					}
				}
			},
			{ max: 5 } as never,
		)
	} catch (error) {
		noteError('row wrapper module', error)
	}

	if (!placed) log('row wrapper: not installed anywhere')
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
			// Only for the log: the rows themselves are inserted by the row wrapper.
			if (!dumped && !everInserted) {
				dumped = true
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
				loggedRows = 0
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
