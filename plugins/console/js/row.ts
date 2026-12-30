/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The Console row in Discord's own settings list, inside the Valenced section.
 *
 * Valenced registers settings rows through its own API - the row is a data
 * entry and the page is ours - so nothing is patched and a client update cannot
 * break it. The row is only put in the section while the switch on the
 * plugin's page is on; the route itself stays registered either way, so the
 * page can also be opened from here.
 */

import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import { log, noteError } from './log'
import ConsoleScreen from './page'

type Any = Record<string, any>

export const ROUTE = 'Console'
const ITEM = 'Console'
const SECTION = 'VALENCED'
const ANCHOR = 'ValencedThemes'

let unregisterItems: (() => void) | undefined
let removeFromSection: (() => void) | undefined
let placed = false
let complained = false

function element(type: Any, props: Any): Any {
	try {
		const React = (valenced as unknown as Any)?.react?.React
		return React.createElement(type, props)
	} catch {
		return null
	}
}

/** The route, registered once: the page the row opens. */
function installItems(): void {
	if (unregisterItems) return
	try {
		unregisterItems = registerSettingsItems({
			[ITEM]: {
				parent: null,
				type: 'route',
				IconComponent: () => element(TableRowAssetIcon, { name: 'WrenchIcon' }),
				useTitle: () => 'Console',
				screen: { route: ROUTE, getComponent: () => ConsoleScreen },
			},
		})
		log('console route registered')
	} catch (error) {
		noteError('settings route', error)
	}
}

function place(): void {
	if (removeFromSection) return
	try {
		removeFromSection = addSettingsItemToSection(SECTION, (items: string[]) => {
			if (items.includes(ITEM)) return items
			const at = items.indexOf(ANCHOR)
			const next = [...items]
			next.splice(at < 0 ? next.length : at, 0, ITEM)
			placed = true
			return next
		})
		log('console row added to settings')
	} catch (error) {
		// The section is created by Valenced when its own settings screen loads,
		// so before that there is nothing to add the row to. Say it once, not
		// once every half second.
		if (!complained) {
			complained = true
			noteError('settings section', error)
		}
	}
}

/** Puts the row in the list, or takes it out, without a reload. */
export function setRowVisible(visible: boolean): void {
	try {
		if (visible) {
			// Registration belongs to onSettingsModulesLoaded, which is how the
			// rows that do open on his phone register. Nothing here registers
			// before the client has its settings modules.
			place()
		} else if (removeFromSection) {
			try {
				removeFromSection()
			} catch (error) {
				noteError('settings row removal', error)
			}
			removeFromSection = undefined
			placed = false
			log('console row removed from settings')
		}
	} catch (error) {
		noteError('settings row', error)
	}
	try {
		refreshSettings()
	} catch {}
}

/**
 * Registers the route and starts watching the switch. Themes places itself as
 * it loads, which can be after us, so the position is tried again for a few
 * seconds when the row is on.
 */
export function installRow(cleanup: (fn: () => unknown) => unknown, wanted: () => boolean): void {
	try {
		onSettingsModulesLoaded(() => {
			try {
				installItems()
				if (wanted()) place()
				try {
					refreshSettings()
				} catch {}
			} catch (error) {
				noteError('settings load', error)
			}
		})
	} catch (error) {
		noteError('settings modules', error)
	}

	let tries = 0
	let timer: ReturnType<typeof setInterval> | undefined
	try {
		timer = setInterval(() => {
			try {
				if (placed || !wanted() || ++tries > 20) {
					if (timer) clearInterval(timer)
					timer = undefined
					return
				}
				installItems()
				place()
				try {
					refreshSettings()
				} catch {}
			} catch {}
		}, 500)
	} catch {}

	cleanup(() => {
		try {
			if (timer) clearInterval(timer)
		} catch {}
		try {
			removeFromSection?.()
		} catch {}
		removeFromSection = undefined
		try {
			unregisterItems?.()
		} catch {}
		unregisterItems = undefined
	})
}
