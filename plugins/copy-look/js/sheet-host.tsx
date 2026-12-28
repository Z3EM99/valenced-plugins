/*
 * Part of Copy Look, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Where the sheet opens from: a row in the profile ••• menu, and the host that
 * draws the sheet. The row only sets the target; the host, mounted on the
 * profile header, draws it. Both are kept here so index.tsx stays about wiring.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { after, before } from '@valenced/patcher'
import { findInReactFiber } from '@valenced/utils/react'
import { useEffect, useState } from 'react'
import { CopySheetModal } from './sheet'
import type { ReactElement } from 'react'

type Any = Record<string, any>

/** The menu components, the same two Profile Actions adds its rows to. */
const MENU_NAMES = ['UserProfileOverflowMenu', 'BotUserProfileOverflowMenu']
const ROW_LABEL = 'Copy look'

/**
 * Who the sheet is open for, kept outside React so a re-render of the profile
 * header (the keyboard opening, for one) never closes it.
 */
const target: { id: string | null; listeners: Set<() => void> } = {
	id: null,
	listeners: new Set(),
}

function notify(): void {
	for (const fn of [...target.listeners]) {
		try {
			fn()
		} catch {
			// One listener failing must not stop the others.
		}
	}
}

export function openSheet(userId: string): void {
	target.id = userId
	if (target.listeners.size === 0) {
		// The host is not mounted on this screen; say so rather than doing nothing.
		try {
			ToastActionCreators.open('com.z3em99.copy-look', {
				text: 'Open a profile first, then Copy look',
			})
		} catch {
			// A toast that cannot be shown is not a failure.
		}
		return
	}
	notify()
}

export function closeSheet(): void {
	target.id = null
	notify()
}

/** One element, made once, so a header re-render does not remount the sheet. */
let hostElement: ReactElement | null = null

export function copyLookHost(): ReactElement {
	if (!hostElement) hostElement = <CopyLookHost key="copy-look-host" />
	return hostElement
}

export function CopyLookHost() {
	const [, bump] = useState(0)
	useEffect(() => {
		const fn = () => bump(n => n + 1)
		target.listeners.add(fn)
		return () => {
			target.listeners.delete(fn)
		}
	}, [])
	return <CopySheetModal userId={target.id} onClose={closeSheet} />
}

function addRow(groups: Any[][], userId: string): boolean {
	if (groups.some(group => group.some(item => item && item.label === ROW_LABEL))) return false
	const row = {
		label: ROW_LABEL,
		action: () => {
			try {
				openSheet(userId)
			} catch {
				// The row must never throw inside Discord's menu.
			}
		},
	}
	// The group above Ignore, exactly where Profile Actions puts its rows.
	const at = groups.findIndex(group =>
		group.some(
			item =>
				item &&
				typeof item.label === 'string' &&
				/^ignore$/i.test(item.label.trim()),
		),
	)
	const group = groups[at > 0 ? at - 1 : 0] || groups[0]
	if (!Array.isArray(group)) return false
	group.push(row)
	return true
}

/** Adds the row to the profile ••• menu. */
export function patchProfileMenu(
	cleanup: (fn: () => unknown) => unknown,
	report: (line: string) => void,
	note: (line: string) => void = () => {},
): void {
	for (const name of MENU_NAMES) {
		try {
			getModules(
				withName(name),
				(module: Any) => {
					try {
						if (typeof module?.default !== 'function') {
							note(`menu: ${name} has no default export`)
							return
						}
						let lastProps: Any | undefined
						cleanup(
							before(module, 'default', (args: Any[]) => {
								lastProps = args?.[0]
								return args
							}),
						)
						cleanup(
							after(module, 'default', (menu: unknown) => {
								const props = lastProps
								lastProps = undefined
								const userId = props?.user?.id ?? props?.userId
								if (typeof userId !== 'string') return menu
								try {
									const holder = findInReactFiber(
										menu as Any,
										(node: Any) => Array.isArray(node?.props?.items),
									)
									const items = holder?.props?.items
									if (!Array.isArray(items)) {
										note('menu: no item groups on the menu')
										return menu
									}
									const groups = (items as unknown[]).filter(group =>
										Array.isArray(group),
									) as Any[][]
									if (groups.length) addRow(groups, userId)
								} catch (error) {
									report(`menu: ${String(error)}`)
								}
								return menu
							}),
						)
						note(`menu: hooked ${name}`)
					} catch (error) {
						report(`menu ${name}: ${String(error)}`)
					}
				},
				{ returnNamespace: true } as never,
			)
		} catch (error) {
			report(`menu ${name}: ${String(error)}`)
		}
	}
}
