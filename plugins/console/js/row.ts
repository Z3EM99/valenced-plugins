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
import { log, mark, noteError } from './log'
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

/**
 * Reports what the client's own settings table holds for us. The row can be on
 * the screen and still open nothing, so this says whether the client knows the
 * item and whether its route is in the table the navigator builds screens from.
 */
function probe(where: string): void {
	try {
		const finders = ((valenced as unknown as Any)?.modules as Any)?.finders as Any
		const filters = (finders as Any)?.filters as Any
		if (typeof finders?.lookupModule !== 'function' || typeof filters?.withProps !== 'function') {
			log(`probe ${where}: the client exposes no module finders`)
			return
		}
		const found = finders.lookupModule(filters.withProps('SETTING_RENDERER_CONFIG'))
		const holder = (Array.isArray(found) ? found[0] : found) as Any
		const config = holder?.SETTING_RENDERER_CONFIG as Any
		if (!config || typeof config !== 'object') {
			log(`probe ${where}: no settings table on the client`)
			return
		}
		const mine = config[ITEM] as Any
		const routes: string[] = []
		for (const key of Object.keys(config)) {
			const item = config[key] as Any
			if (item?.type === 'route' && item?.screen?.route) routes.push(String(item.screen.route))
		}
		log(
			`probe ${where}: row ${mine ? `present (${mine.type}, route ${mine.screen?.route})` : 'MISSING'}, ${routes.length} route rows, ours among them: ${routes.includes(ROUTE) ? 'yes' : 'no'}`,
		)
		log(`probe ${where}: routes seen: ${routes.slice(0, 6).join(', ')}`)
	} catch (error) {
		noteError(`probe ${where}`, error)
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
				screen: {
					route: ROUTE,
					getComponent: () => {
						mark(`route: screen requested for ${ROUTE}`)
						return ConsoleScreen
					},
				},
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
			log(`console row placed in ${SECTION} among: ${items.slice(0, 8).join(', ')}`)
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
	const probes: Array<ReturnType<typeof setTimeout>> = []
	try {
		onSettingsModulesLoaded(() => {
			try {
				installItems()
				if (wanted()) place()
				try {
					refreshSettings()
				} catch {}
				// The client installs its settings table a moment after the
				// modules load, so ask it twice, once it has had the time.
				probes.push(setTimeout(() => probe('after load'), 1200))
				probes.push(setTimeout(() => probe('later'), 6000))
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
			for (const id of probes) clearTimeout(id)
		} catch {}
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
