/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { after, before } from '@valenced/patcher'
import { findInReactFiber } from '@valenced/utils/react'
import {
	avatarUrl,
	bannerUrl,
	factsFor,
	hexColor,
	saveImage,
	userById,
} from './actions'
import { copy, log, noteError, toast } from './log'
import { settings } from './store'
import type { Settings } from './store'
import type { SaveRoute } from './actions'

type Any = Record<string, any>

/**
 * The components Discord renders for a person's profile menu. The menu is a
 * context menu whose rows are plain `items` data, grouped into arrays, not
 * ActionSheetRows; the groups are what we add to.
 */
const MENU_NAMES = ['UserProfileOverflowMenu', 'BotUserProfileOverflowMenu']

/** How far the fallback dump may walk, and how many lines it may write. */
const NODE_BUDGET = 6000
const DUMP_LINES = 140

const patchBefore = before as unknown as (target: Any, key: string, fn: Any) => any
const patchAfter = after as unknown as (target: Any, key: string, fn: Any) => any
const findModule = getModules as unknown as (
	filter: Any,
	callback: Any,
	options: Any,
) => any
const named = withName as unknown as (name: string) => Any
const findInFiber = findInReactFiber as unknown as (
	node: Any,
	predicate: (node: Any) => boolean,
) => Any

interface Item {
	id: keyof Settings
	label: string
	run(userId: string): void
}

function say(route: SaveRoute, what: string): void {
	if (route === 'gallery' || route === 'discord') {
		toast(`${what} saved to your gallery`)
	} else if (route === 'share') {
		toast(`${what} is ready to save`)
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
		run: userId => void copyColour(userId, 'banner'),
	},
	{
		id: 'primaryTheme',
		label: 'Copy Primary Profile Theme',
		run: userId => void copyColour(userId, 'primary'),
	},
	{
		id: 'accentTheme',
		label: 'Copy Accent Profile Theme',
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
		if (typeof props.label === 'string') bits.push(`label="${props.label}"`)
		if (typeof props.onPress === 'function') bits.push('onPress')
		if (Array.isArray(props.items)) bits.push(`items=${props.items.length}`)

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

/** The row groups the menu renders, which is where its rows live. */
function findGroups(menu: unknown): Any[][] | null {
	const holder = findInFiber(
		menu as Any,
		node => Array.isArray((node as Any)?.props?.items),
	)
	const items = holder?.props?.items
	if (!Array.isArray(items)) return null
	const groups = (items as unknown[]).filter(group => Array.isArray(group))
	return groups.length > 0 ? (groups as Any[][]) : null
}

function labelOf(item: Any): string {
	return typeof item?.label === 'string' ? item.label.trim().toLowerCase() : ''
}

/** Adds the enabled rows at the end of the group above the Ignore row. */
function addItems(groups: Any[][], userId: string): number {
	const labels = new Set(ITEMS.map(item => item.label))
	const already = groups.some(group =>
		group.some(item => labels.has(item?.label)),
	)
	if (already) return 0

	const on = settings()
	const rows: Any[] = []
	for (const item of ITEMS) {
		if (!on[item.id]) continue
		rows.push({
			label: item.label,
			action: () => {
				try {
					item.run(userId)
				} catch (error) {
					noteError(`action ${item.id}`, error)
				}
			},
		})
	}
	if (rows.length === 0) return 0

	const destructive = groups.findIndex(group =>
		group.some(item => labelOf(item) === 'ignore'),
	)
	const target = destructive > 0 ? destructive - 1 : 0
	const group = groups[target]
	if (!Array.isArray(group)) return 0
	group.push(...rows)
	return rows.length
}

/** Hooks one profile menu component and adds the rows to what it returns. */
function hookMenu(
	cleanup: (fn: () => unknown) => unknown,
	name: string,
): void {
	let lastProps: Any | undefined
	let reported = false

	const apply = (module: Any): void => {
		if (typeof module?.default !== 'function') {
			log(`profile menu: ${name} is not a component, skipped`)
			return
		}

		try {
			cleanup(
				patchBefore(module, 'default', (args: Any[]) => {
					lastProps = args?.[0]
					return args
				}),
			)
			cleanup(
				patchAfter(module, 'default', (menu: unknown) => {
					const props = lastProps
					lastProps = undefined
					const userId = (props as Any)?.user?.id ?? (props as Any)?.userId
					if (typeof userId !== 'string') return menu

					// Runs during render, so it must never throw.
					try {
						const groups = findGroups(menu)
						if (!groups) {
							if (!reported) {
								reported = true
								log('profile menu: no item groups found, dumping the menu')
								dumpTree(menu)
							}
							return menu
						}
						const added = addItems(groups, userId)
						if (added > 0) {
							log(`profile menu: ${added} rows added for ${userId}`)
						} else if (!reported) {
							reported = true
							log('profile menu: nothing added, rows are off or already there')
						}
					} catch (error) {
						noteError('profile menu', error)
					}
					return menu
				}),
			)
		} catch (error) {
			noteError(`profile menu ${name}`, error)
		}
	}

	try {
		const unsubscribe = findModule(named(name), apply, {
			returnNamespace: true,
		} as never)
		if (typeof unsubscribe === 'function') cleanup(unsubscribe as never)
	} catch (error) {
		noteError(`profile menu ${name} find`, error)
	}
}

export function patchProfileMenu(
	cleanup: (fn: () => unknown) => unknown,
): void {
	for (const name of MENU_NAMES) hookMenu(cleanup, name)
}
