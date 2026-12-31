/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a row of our own on the app's Valenced page, the page that lists
 * every plugin and the app's plugin rows.
 *
 * Wrapping the page's screen did not work: the app builds that page from the
 * settings registry, and a screen taken from the registry after boot is not the
 * one the navigator already built. Adding an item to the registry does work,
 * because the page is drawn from those items: a row of type "pressable" with
 * parent "Valenced" is exactly what Source Repository, License, Discord Server
 * and Reload App are, so this registers one more of them.
 *
 * Nothing existing is ever touched: the row is added, and removed again when the
 * plugin stops. Its shape is copied from a real pressable row of the app's, and
 * that shape is logged once so the contract can be read off the log.
 */
import { sConfig } from '@valenced/discord/_/modules/settings'
import {
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItem,
} from '@valenced/discord/modules/settings'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { createElement } from 'react'
import { check } from './flow'
import { live, usable } from './live'
import { log, noteError } from './log'
import { settings } from './store'

type Any = Record<string, any>

/** Our row: a key of our own, so nothing else can collide with it. */
const KEY = 'com.z3em99.plugin-manager.check'
const PARENT = 'Valenced'
const TITLE = 'Check for updates'

/** The app's item, kept while our row is in the registry. */
let registered: (() => void) | null = null
/** Set when the plugin stops, so a late settings load cannot add the row afterwards. */
let stopped = false

/** What kind of value a field holds, for the shape line. Never the value itself. */
function kindOf(value: unknown): string {
	if (value === null) return 'null'
	if (Array.isArray(value)) return 'array'
	return typeof value
}

/** One line of field names and what kind of thing each is, no values. */
function shape(item: Any): string {
	return Object.keys(item ?? {})
		.map(name => `${name}:${kindOf(item[name])}`)
		.join(' ')
}

const isAction = (name: string) => /press|select|action|handler|click|trigger|onrun/i.test(name)
const isTitle = (name: string) =>
	/title|label|name|text|caption/i.test(name) && !/subtitle|sub\b|icon/i.test(name)
const isIcon = (name: string) => /icon/i.test(name)
const isScreen = (name: string) => /screen|route/i.test(name)
const isIdentity = (name: string) => name === 'key' || name === 'id'

/** Our own icon for the row, when the app's icon component can be used. */
function ourIcon(): any {
	const Icon = usable(TableRowAssetIcon)
	return Icon ? createElement(Icon, { name: 'RetryIcon' }) : null
}

/**
 * Our row, built on the shape of one of the app's own pressable rows.
 *
 * The app's fields are kept in their own names and kinds - so whatever the page
 * reads, it finds - and only the values that describe this row are replaced:
 * the parent, the type, the title, the action, and the identity.
 */
function ourRow(reference: Any): Any {
	const row: Any = { ...reference }
	for (const name of Object.keys(row)) {
		const value = row[name]
		if (name === 'parent') {
			row[name] = PARENT
			continue
		}
		if (name === 'type') {
			row[name] = 'pressable'
			continue
		}
		if (isIdentity(name)) {
			row[name] = KEY
			continue
		}
		if (isScreen(name)) {
			delete row[name]
			continue
		}
		if (isIcon(name) && typeof value === 'function') {
			row[name] = ourIcon
			continue
		}
		if (isAction(name)) {
			row[name] = name.startsWith('use')
				? () => () => void check(true)
				: () => void check(true)
			continue
		}
		if (isTitle(name)) {
			row[name] = typeof value === 'function' ? () => TITLE : TITLE
			continue
		}
		// Any other hook of the app's row would draw that row's own state on ours.
		if (typeof value === 'function' && name.startsWith('use')) {
			row[name] = () => undefined
		}
	}
	return row
}

/** Takes our row back out, and rebuilds the settings without it. */
function remove(): void {
	if (!registered) {
		log('entry: no row of ours is in the registry, so there is nothing to remove')
		return
	}
	const unregister = registered
	registered = null
	try {
		unregister()
		log('entry: the row is out of the registry')
	} catch (error) {
		noteError('entry: removing the row', error)
	}
	try {
		refreshSettings()
		log('entry: settings refreshed after the row was removed')
	} catch (error) {
		noteError('entry: refreshing the settings after removing the row', error)
	}
}

/** Adds our row to the app's Valenced page, once, and never touches an existing item. */
export function addEntry(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	cleanup(() => {
		stopped = true
		log('entry: the plugin is stopping, taking our row out')
		remove()
	})

	const install = () => {
		if (stopped) {
			log('entry: the plugin has stopped, so nothing is added')
			return
		}
		if (registered) {
			log('entry: our row is already in the registry, nothing more to do')
			return
		}

		let row: Any
		let referenceName = ''
		try {
			const registry = live(sConfig) as Any
			if (registry == null) {
				log('entry: the app settings registry is not reachable, so no row is added')
				return
			}
			const entries = Object.entries(registry) as Array<[string, Any]>
			log(`entry: the settings registry is reachable, ${entries.length} items`)

			if (registry[KEY]) {
				log(`entry: ${KEY} is already in the registry, taking it as ours`)
				registered = () => {
					delete registry[KEY]
				}
				return
			}

			if (settings().registryDump) {
				entries.slice(0, 80).forEach(([name, item], index) => {
					const rest = Object.fromEntries(
						Object.entries(item ?? {}).filter(
							([field]) => field !== 'parent' && field !== 'type',
						),
					)
					log(
						`entry: registry[${index}] key=${name} parent=${String(item?.parent)} type=${String(item?.type)} ${shape(rest)}`,
					)
				})
				if (entries.length > 80) {
					log(`entry: ${entries.length} items in all, only the first 80 are listed`)
				}
			} else {
				log('entry: the registry listing is off; switch "Log every settings page" on to see it')
			}

			const pressables = entries.filter(([, item]) => item?.type === 'pressable')
			log(`entry: the registry has ${pressables.length} pressable rows`)
			const reference =
				pressables.find(([, item]) => item?.parent === PARENT) ?? pressables[0]
			if (!reference) {
				log('entry: there is no pressable row to copy the shape from, so no row is added')
				return
			}
			referenceName = reference[0]
			log(`entry: copying the shape of ${referenceName}: ${shape(reference[1])}`)
			row = ourRow(reference[1])
			log(`entry: our row will be ${shape(row)}`)
		} catch (error) {
			noteError('entry: reading the settings registry', error)
			return
		}

		try {
			const unregister = registerSettingsItem(KEY, row)
			registered = typeof unregister === 'function' ? unregister : () => {
				const registry = live(sConfig) as Any
				if (registry) delete registry[KEY]
			}
			log(`entry: "${TITLE}" is registered as ${KEY} under ${PARENT}, copied from ${referenceName}`)
		} catch (error) {
			registered = null
			noteError('entry: registering the row', error)
			return
		}

		try {
			refreshSettings()
			log('entry: settings refreshed, so the Valenced page is rebuilt with the row')
		} catch (error) {
			noteError('entry: refreshing the settings', error)
		}
	}

	try {
		const off = onSettingsModulesLoaded(() => {
			log('entry: the settings modules are loaded, adding the row')
			install()
		})
		if (typeof off === 'function') cleanup(off as () => unknown)
	} catch (error) {
		noteError('entry: waiting for the settings modules', error)
	}
}
