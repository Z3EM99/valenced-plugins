/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The row in Settings, done the way the plugins that already work on this client do it:
 * registerSettingsItems with a key of our own, addSettingsItemToSection('VALENCED', ...), then
 * refreshSettings. That is what Plugin Browser, Themes, Developer Kit and Decor do, and what
 * they do not do is touch an entry the app registered itself.
 */
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import { createElement } from 'react'
import { iconName } from './icons'
import { usable } from './live'
import { log, noteError } from './log'
import PluginsPageScreen, { pluginSettingsKeys, pluginsPage } from './page'

type Any = Record<string, any>

/** Our own key. The app's own entry, ValencedPlugins, is never written to. */
export const KEY = 'com.z3em99.plugin-manager.plugins'
/** The section the app's own Plugins row lives in. */
const SECTION = 'VALENCED'
/** The app's own row, so ours can go straight under it. */
const APP_ROW = 'ValencedPlugins'
/** What the row says next to the app's own "Plugins". */
const TITLE = 'Plugins & Updates'

/** Set when the plugin stops, so a late settings load cannot add anything after that. */
let stopped = false
/** Everything the registration did, undone in reverse. */
let undo: Array<() => void> = []

/** The row's icon, read while it is drawn, never while the script loads. */
function RowIcon() {
	const Icon = usable(TableRowAssetIcon)
	const name = iconName(['RefreshIcon', 'RetryIcon', 'CircleCheckIcon'])
	if (!Icon || !name) return null
	return createElement(Icon as Any, { name })
}

/** Takes the row and the page back out of Settings. */
function putBack(): void {
	const steps = undo
	undo = []
	for (const step of steps.reverse()) {
		try {
			step()
		} catch (error) {
			noteError('row: taking the row back out', error)
		}
	}
	try {
		refreshSettings()
		log('row: the row is out of Settings and the list is rebuilt')
	} catch (error) {
		noteError('row: refreshing the settings after the restore', error)
	}
}

/** Puts our row under the app's own Plugins row, and the page behind it. */
export function addRow(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	cleanup(() => {
		stopped = true
		log('row: the plugin is stopping, taking the row back out')
		putBack()
	})

	const install = () => {
		if (stopped) {
			log('row: the plugin has stopped, so nothing is added')
			return
		}
		if (!pluginsPage()) {
			// Fail closed: with no Plugins page to draw, nothing at all is registered.
			log('row: this build has no pluginSettings.PluginsPage, so no row is registered')
			log(`row: the plugin settings object exposes: ${pluginSettingsKeys()}`)
			return
		}

		try {
			const unregister = registerSettingsItems({
				[KEY]: {
					parent: null,
					type: 'route',
					IconComponent: RowIcon,
					useTitle: () => TITLE,
					screen: {
						route: KEY,
						getComponent: () => PluginsPageScreen,
					},
				} as Any,
			})
			undo.push(() => unregister())

			let placed = false
			try {
				// Straight under the app's own row, wherever that row currently sits.
				const place = (items: string[]) => {
					const next = [...items]
					const at = next.indexOf(APP_ROW)
					next.splice(at >= 0 ? at + 1 : next.length, 0, KEY)
					return next
				}
				const removeFromSection = addSettingsItemToSection(SECTION, place as Any)
				undo.push(() => removeFromSection())
				placed = true
			} catch (error) {
				noteError('row: putting the row in the Valenced section', error)
			}

			refreshSettings()
			log(`row: registered "${TITLE}" at ${KEY}${placed ? `, right under ${APP_ROW}` : ', not placed in a section'}`)
			log('row: the app rebuilds the settings list itself, and its own entry was never touched')
		} catch (error) {
			noteError('row: registering', error)
		}
	}

	try {
		const off = onSettingsModulesLoaded(() => {
			log('row: the settings modules are loaded, adding the row')
			install()
		})
		if (typeof off === 'function') cleanup(off)
	} catch (error) {
		noteError('row: waiting for the settings modules', error)
	}
}
