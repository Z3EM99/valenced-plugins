import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import CatalogueScreen from './catalogue'
import { log, noteError } from './log'

/**
 * The row in Discord's Settings, inside the Valenced section and above the
 * other plugin rows.
 *
 * Valenced registers settings rows through its own API, so nothing is patched:
 * the row is a data entry and the page behind it is ours.
 */

const ROUTE = 'Discord Extensions'
const ITEM = 'DiscordExtensions'
const SECTION = 'VALENCED'

/** What the Copy log says about the row. */
export const rowStatus = {
	state: 'not tried',
	section: 'none',
	detail: '',
}

let active: (() => void) | null = null

/** Puts the row in Settings, or takes it out, and reports which. */
export function applyRow(on: boolean): void {
	try {
		active?.()
	} catch {
		// An old row that cannot be removed is replaced below.
	}
	active = null
	if (!on) {
		rowStatus.state = 'off'
		log('row: off')
		return
	}
	try {
		active = install()
	} catch (error) {
		rowStatus.state = 'failed'
		noteError('row', error)
	}
}

/** Adds the row to Discord's Settings. Returns its undo. */
function install(): () => void {
	let undo: () => void = () => {}

	try {
		const stop = onSettingsModulesLoaded(() => {
			try {
				undo = register()
			} catch (error) {
				noteError('row register', error)
			}
		})
		rowStatus.state = 'registered'
		log('row: registered')
		return () => {
			try {
				stop()
			} catch {
				// Already stopped.
			}
			try {
				undo()
			} catch {
				// Already removed.
			}
			rowStatus.state = 'removed'
		}
	} catch (error) {
		noteError('row install', error)
		rowStatus.state = 'failed'
		return () => {}
	}
}

/** Registers the item and places it first in the Valenced section. */
function register(): () => void {
	const unregister = registerSettingsItems({
		[ITEM]: {
			parent: null,
			type: 'route' as const,
			IconComponent: () => <TableRowAssetIcon name="MagnifyingGlassIcon" />,
			useTitle: () => 'Extensions',
			screen: { route: ROUTE, getComponent: () => CatalogueScreen },
		},
	})

	let remove: (() => void) | undefined
	let placed = false

	const place = () => {
		try {
			remove?.()
			remove = addSettingsItemToSection(SECTION, items => {
				rowStatus.detail = items.slice(0, 8).join(', ')
				if (items.includes(ITEM)) {
					placed = true
					return items
				}
				return [ITEM, ...items]
			})
			rowStatus.section = SECTION
			placed = true
		} catch (error) {
			rowStatus.section = `failed: ${String(error).slice(0, 60)}`
			noteError('row place', error)
		}

		try {
			refreshSettings()
		} catch {
			// The list is rebuilt on the next settings open anyway.
		}
	}

	place()

	// Themes and the other rows place themselves as they load, which can be
	// after us, so the position is asked for again for a few seconds.
	let tries = 0
	const timer = setInterval(() => {
		if (placed || ++tries > 20) clearInterval(timer)
		else place()
	}, 500)

	return () => {
		try {
			clearInterval(timer)
		} catch {
			// Nothing to clear.
		}
		try {
			remove?.()
		} catch {
			// Already gone.
		}
		try {
			unregister()
		} catch {
			// Already gone.
		}
		try {
			refreshSettings()
		} catch {
			// Nothing else to do.
		}
	}
}
