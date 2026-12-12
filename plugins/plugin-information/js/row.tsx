import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import InformationScreen, { ReleaseRoute, ReleasesScreen, SettingsRoute } from './list'
import SettingsScreen from './settingsScreen'

/**
 * The row in Discord's Settings, inside the Valenced section.
 *
 * Valenced registers settings rows through its own API, so nothing is patched:
 * the row is a data entry and the page is ours.
 */

const ROUTE = 'Plugins Information'
const ITEM = 'PluginInformation'
const SECTION = 'VALENCED'
const ANCHOR = 'ValencedThemes'

/** What the Copy log says about the row. */
export const rowStatus = {
	state: 'not tried',
	section: 'none',
	detail: '',
}

/** Adds the row to Discord's Settings. Returns its undo. */
export function installSettingsRow(): () => void {
	let undo: () => void = () => {}

	const stop = onSettingsModulesLoaded(() => {
		undo = register()
	})

	rowStatus.state = 'registered'

	return () => {
		stop()
		undo()
	}
}

/**
 * Puts the row in the Valenced section, above Themes when that row is there.
 * Themes places itself as it loads, which can be after us, so the position is
 * reapplied for a few seconds and the list is asked to rebuild each time.
 */
function register(): () => void {
	const item = {
		parent: null,
		type: 'route' as const,
		IconComponent: () => <TableRowAssetIcon name="RefreshIcon" />,
		useTitle: () => 'Plugins Information',
		screen: { route: ROUTE, getComponent: () => InformationScreen },
	}

	const unregister = registerSettingsItems({
		[ITEM]: item,
		PluginInformationPreferences: {
			parent: ITEM,
			type: 'route',
			IconComponent: () => <TableRowAssetIcon name="SettingsIcon" />,
			useTitle: () => 'Settings',
			screen: { route: SettingsRoute, getComponent: () => SettingsScreen },
		},
		PluginInformationReleases: {
			parent: ITEM,
			type: 'route',
			IconComponent: () => <TableRowAssetIcon name="RefreshIcon" />,
			useTitle: () => 'Release Dates',
			screen: { route: ReleaseRoute, getComponent: () => ReleasesScreen },
		},
	})

	let remove: (() => void) | undefined
	let placed = false

	const place = () => {
		try {
			remove?.()
			remove = addSettingsItemToSection(SECTION, items => {
				rowStatus.detail = items.slice(0, 8).join(', ')
				if (items.includes(ANCHOR)) placed = true
				if (items.includes(ITEM)) return items
				const at = items.indexOf(ANCHOR)
				const next = [...items]
				next.splice(at < 0 ? next.length : at, 0, ITEM)
				return next
			})
			rowStatus.section = SECTION
		} catch (error) {
			rowStatus.section = `failed: ${String(error).slice(0, 60)}`
		}

		try {
			refreshSettings()
		} catch {}
	}

	place()

	let tries = 0
	const timer = setInterval(() => {
		if (placed || ++tries > 20) clearInterval(timer)
		else place()
	}, 500)

	return () => {
		clearInterval(timer)
		remove?.()
		unregister()
		try {
			refreshSettings()
		} catch {}
	}
}
