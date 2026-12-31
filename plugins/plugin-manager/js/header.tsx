/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a pill in the header of the plugins list, beside whatever the app
 * puts there itself.
 *
 * The app's own plugins-list screen is not found by module path: Valenced's
 * bundle is a single script the app loads as one module, so its own files never
 * appear in the app's import table and a path lookup can never match. What the
 * app does expose is its settings registry, where every settings page is an
 * item with a screen component. The plugins list is one of those items, so this
 * takes that item, keeps it, and puts it back with the same screen wrapped:
 * the app's screen is still the app's screen, its own header button is still
 * its own, and the only thing added is the pill in front of it.
 *
 * The app is never left changed: the item is put back when the plugin stops,
 * the item is only ever taken once, and a failure at any step stops the whole
 * thing before anything is written.
 *
 * Every step is logged, one line each, so the log says exactly how far it got.
 */
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { sConfig } from '@valenced/discord/_/modules/settings'
import {
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItem,
} from '@valenced/discord/modules/settings'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count, subscribe } from './flow'
import { live } from './live'
import { log, noteError } from './log'
import { settings, useSettings } from './store'

type Any = Record<string, any>

/** The app's own page that lists every plugin: its key, and the name it is registered under. */
const LIST_KEY = 'Valenced'
const LIST_ROUTE = 'Valenced'
/** The name an older build may use for the same page. */
const SETTING_KEY = 'ValencedPlugins'
/** This plugin's own settings page, which must never be mistaken for the list. */
const OWN_ID = 'com.z3em99.plugin-manager'
/** Marks the options this plugin sets itself, so they are never wrapped again. */
const OWN_OPTIONS = 'com.z3em99.plugin-manager.headerRight'
const SCREEN = 'plugins/start/settings.plugins/screens/ValencedPluginsSettingScreen.tsx'

/** The app's own item, kept while it is out of the registry. Null when nothing is taken. */
let taken: { key: string; item: Any } | null = null
/** Set when the plugin stops, so a late settings load cannot change the app after that. */
let stopped = false
/** The screen component already wrapped, so a rebuild does not remount the screen. */
let wrapped: { original: any; component: any } | null = null
/** One line each for things that happen on every draw, so the log stays readable. */
const said = { screen: false, options: false, row: false, kind: '' }

/** A component React can draw: a function, or a memo/forwardRef object. */
function isComponent(value: unknown): boolean {
	if (typeof value === 'function') return true
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as Any).$$typeof !== undefined
	)
}

/** Hands the app's unpatch to the plugin only when the app actually gave one back. */
function keep(cleanup: (fn: () => unknown) => unknown, unpatch: unknown): void {
	if (typeof unpatch === 'function') cleanup(unpatch as () => unknown)
}

/** The app's own header button, drawn exactly as the app made it. */
function AppRight({ value, props }: { value: any; props?: Any }) {
	if (value == null) return null
	if (typeof value === 'function') return createElement(value, props ?? null)
	if (typeof value === 'object' && (value as Any).$$typeof) return value
	return null
}

/** The app's button with our pill in front of it: the pill first, the app's own second. */
function HeaderRight({ app, appProps }: { app: any; appProps?: Any }) {
	const styles = getStyles()
	const focused = (ReactNavigationNative as Any)?.useIsFocused?.() ?? true
	if (!focused && app == null) return null
	if (!said.row) {
		said.row = true
		log(
			focused
				? 'header: drawing the row, pill first and the app button second'
				: 'header: drawing the row without the pill, the list is not focused',
		)
	}
	return (
		<View style={styles.row}>
			{focused ? createElement(Pill) : null}
			{createElement(AppRight, { value: app, props: appProps })}
		</View>
	)
}

/** The options the app set, given back with the pill added in front of its own header button. */
function withPill(options: Any): Any {
	if (!options || typeof options !== 'object' || !('headerRight' in options)) {
		return options
	}
	// Our own header options, added when the app sets none: never wrapped around themselves.
	if (options[OWN_OPTIONS]) return options
	const app = options.headerRight
	const kind =
		app == null ? 'nothing' : typeof app === 'function' ? 'function' : 'element'
	if (!said.options) {
		said.options = true
		log(`header: the app set its header right as a ${kind}, kept as it is`)
	} else if (said.kind !== kind) {
		log(`header: the app changed its header right to a ${kind}, kept as it is`)
	}
	said.kind = kind
	return {
		...options,
		headerRight: (props: Any) => createElement(HeaderRight, { app, appProps: props }),
	}
}

/** The pill: what the count is, and what it does. */
export function Pill() {
	const styles = getStyles()
	const current = useSettings()
	const [updates, setUpdates] = useState(count())
	const [busy, setBusy] = useState(false)

	useEffect(() => subscribe(() => setUpdates(count())), [])

	if (!current.button) return null

	const label = busy ? 'Checking...' : 'Check updates'

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Check for updates"
			hitSlop={8}
			onPress={() => {
				if (busy) return
				setBusy(true)
				log('header: the pill was pressed')
				void check(true).finally(() => setBusy(false))
			}}
			style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
		>
			<Text style={styles.pillText}>{label}</Text>
			{current.count && updates > 0 ? (
				<View style={styles.badge}>
					<Text style={styles.badgeText}>{updates}</Text>
				</View>
			) : null}
		</Pressable>
	)
}

/** The app's screen, with the pill put into the header the screen sets for itself. */
function makeScreen(Original: any) {
	function WithPill(props: Any) {
		const nav = (ReactNavigationNative as Any)?.useNavigation?.()
		const installed = useRef<Any>(null)
		const restore = useRef<(() => void) | null>(null)
		const seen = useRef(0)

		if (!said.screen) {
			said.screen = true
			log(
				nav
					? 'header: the plugins list screen rendered with its navigation object'
					: 'header: the plugins list screen rendered without a navigation object',
			)
		}

		// Put in place while the screen renders, so it is already there when the screen's own
		// effect sets its header: the app's button is taken as it comes and never rebuilt.
		if (nav && typeof nav.setOptions === 'function' && installed.current !== nav) {
			restore.current?.()
			try {
				const original = nav.setOptions
				const patched = (options: Any) => {
					seen.current += 1
					return typeof options === 'function'
						? original.call(nav, options)
						: original.call(nav, withPill(options))
				}
				nav.setOptions = patched
				installed.current = nav
				restore.current = () => {
					if (nav.setOptions === patched) nav.setOptions = original
				}
				log('header: waiting for the screen to set its own header')
			} catch (error) {
				noteError('header: could not take over setOptions', error)
			}
		} else if (nav && installed.current !== nav) {
			log('header: this navigation object has no setOptions, so the header is left alone')
		}

		// Runs after the screen's own layout effect, so an app that sets a header has done it by now.
		useLayoutEffect(() => {
			if (!nav || typeof nav.setOptions !== 'function') return
			if (seen.current > 0) return
			try {
				log('header: the app sets no header button here, so the pill is added on its own')
				nav.setOptions({
					headerRight: (props: Any) =>
						createElement(HeaderRight, { app: null, appProps: props }),
					[OWN_OPTIONS]: true,
				})
			} catch (error) {
				noteError('header: adding the pill on its own', error)
			}
		}, [nav])

		useEffect(
			() => () => {
				restore.current?.()
				restore.current = null
				installed.current = null
				log('header: the plugins list screen went away, setOptions put back')
			},
			[],
		)

		if (!isComponent(Original)) {
			log('header: the app screen component is not there, so nothing is drawn for it')
			return null
		}

		return createElement(Original as Any, props)
	}

	return WithPill
}

/**
 * Every string the item offers, including its registry key and its screen's own fields.
 * These are what the matching looks at.
 */
function fieldsOf(key: string, item: Any): Array<[string, string]> {
	const out: Array<[string, string]> = [['key', key]]
	for (const [name, value] of Object.entries(item ?? {})) {
		if (typeof value === 'string') out.push([name, value])
	}
	const screen = item?.screen
	if (screen && typeof screen === 'object') {
		for (const [name, value] of Object.entries(screen)) {
			if (typeof value === 'string') out.push([`screen.${name}`, value])
		}
	}
	return out
}

/**
 * One line about an item, for the dump: its key, type, title, route and its other string
 * fields, so the item can still be recognised when its title is a hook that cannot be called
 * outside a render.
 */
function describe(key: string, item: Any): string {
	const type = typeof item?.type === 'string' ? item.type : '?'
	let title = '?'
	try {
		title = typeof item?.useTitle === 'function' ? String(item.useTitle()) : '?'
	} catch {
		title = '(hook)'
	}
	const route = typeof item?.screen?.route === 'string' ? item.screen.route : '?'
	const extra = fieldsOf(key, item)
		.filter(([name, value]) => !['key', 'type', 'screen.route'].includes(name) && value !== title && value !== route)
		.slice(0, 4)
		.map(([name, value]) => `${name}=${value}`)
		.join(' ')
	return `key=${key} type=${type} title=${title} route=${route}${extra ? ` ${extra}` : ''}`
}

/** Anything that names a page other than the plugins list itself. */
const NOT_THE_LIST = /advanced|browse|update|search|setting|theme|repositor|license|discord|reload|developer|version/i

/** The plugins list item, found by the app's own names rather than by a key this build may not use. */
function findPluginsItem(
	registry: Any,
): { key: string; item: Any; how: string; candidates: string[] } | null {
	const entries = Object.keys(registry)
		.map(key => ({ key, item: registry[key] as Any }))
		.filter(entry => entry.item && typeof entry.item === 'object')

	/** This plugin's own settings page looks like the list in every way except that it is ours. */
	const isOurs = (entry: { key: string; item: Any }) =>
		entry.key === OWN_ID || fieldsOf(entry.key, entry.item).some(([, value]) => value === OWN_ID)

	const withoutOurs = (list: Array<{ key: string; item: Any }>) => {
		const kept: Array<{ key: string; item: Any }> = []
		for (const entry of list) {
			if (isOurs(entry)) {
				log(`header: leaving out ${entry.key}, that is this plugin's own settings page`)
				continue
			}
			kept.push(entry)
		}
		return kept
	}

	const pick = (
		list: Array<{ key: string; item: Any }>,
		how: string,
	): { key: string; item: Any; how: string; candidates: string[] } | null => {
		const kept = withoutOurs(list)
		if (!kept.length) return null
		const names = kept.map(entry => describe(entry.key, entry.item))
		if (kept.length > 1) {
			log(`header: ${kept.length} items match ${how}, taking the first:`)
			for (const name of names) log(`header: candidate ${name}`)
		}
		return { ...kept[0], how, candidates: names }
	}

	return (
		pick(
			entries.filter(entry => entry.key === LIST_KEY && entry.item?.type === 'route'),
			`key is "${LIST_KEY}" and it is a route`,
		) ??
		pick(
			entries.filter(entry => entry.item?.screen?.route === LIST_ROUTE),
			`screen.route is "${LIST_ROUTE}"`,
		) ??
		pick(
			entries.filter(entry =>
				fieldsOf(entry.key, entry.item).some(([, value]) => value === SETTING_KEY),
			),
			`a field equal to "${SETTING_KEY}"`,
		) ??
		pick(
			entries.filter(entry =>
				fieldsOf(entry.key, entry.item).some(([, value]) => /plugins?\s*list/i.test(value)),
			),
			'/plugins? list/i',
		) ??
		pick(
			entries.filter(entry =>
				fieldsOf(entry.key, entry.item).some(([, value]) => /plugin/i.test(value)) &&
				!fieldsOf(entry.key, entry.item).some(([, value]) => NOT_THE_LIST.test(value)),
			),
			'/plugin/i, leaving out the other plugin pages',
		)
	)
}

/** The app's screen component, wrapped once and kept, so a rebuild does not remount it. */
function wrapScreen(screen: Any): any {
	let original: any
	try {
		original = screen.getComponent()
	} catch (error) {
		noteError('header: asking the item for its screen', error)
		return undefined
	}
	if (!isComponent(original)) {
		log('header: the item handed back no screen component, so the screen is left as it is')
		return original
	}
	if (wrapped && wrapped.original === original) return wrapped.component
	wrapped = { original, component: makeScreen(original) }
	return wrapped.component
}

/** Puts the app's own item back, and rebuilds the settings with it. */
function putBack(): void {
	if (!taken) {
		log('header: nothing was taken, so there is nothing to put back')
		return
	}
	const { key, item } = taken
	taken = null
	try {
		registerSettingsItem(key, item)
		log(`header: the app's own item is back at ${key}`)
	} catch (error) {
		noteError('header: putting the item back', error)
	}
	try {
		refreshSettings()
		log('header: settings refreshed after the restore')
	} catch (error) {
		noteError('header: refreshing the settings after the restore', error)
	}
}

/** Takes the app's own plugins-list item, and gives it back with the screen wrapped. */
export function patchHeader(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	cleanup(() => {
		stopped = true
		log('header: the plugin is stopping, putting the app back')
		putBack()
	})

	log('header: looking for the plugins list screen module by path')
	try {
		const found = lookupModuleWithImportedPath(SCREEN)
		log(
			found && (found as Any)[1] !== undefined
				? 'header: the screen module was found by path'
				: 'header: the screen module is not in the app import table, which is expected on this build',
		)
	} catch (error) {
		noteError('header: path lookup', error)
	}

	const install = () => {
		if (stopped) {
			log('header: the plugin has stopped, so the app is left untouched')
			return
		}
		if (taken) {
			log('header: the plugins list item is already taken, nothing more to do')
			return
		}

		// Nothing below writes to the app until every piece has been found.
		let key: string
		let item: Any
		let screen: Any
		try {
			// The live registry object itself, not the loader's stand-in for it.
			const registry = live(sConfig) as Any
			if (registry == null) {
				log('header: the app settings registry is not reachable, so the header is left alone')
				return
			}
			const keys = Object.keys(registry)
			log(`header: the settings registry is reachable, ${keys.length} items`)

			// The whole registry, one line each, only when the setting asks for it.
			if (settings().registryDump) {
				const shown = keys.slice(0, 80)
				log(`header: listing ${shown.length} of ${keys.length} settings pages`)
				shown.forEach((name, index) => {
					try {
						log(`header: registry[${index}] ${describe(name, registry[name])}`)
					} catch (error) {
						noteError(`header: registry[${index}] ${name}`, error)
					}
				})
				if (keys.length > shown.length) {
					log(`header: ${keys.length} items in all, only the first ${shown.length} are listed`)
				}
			} else {
				log('header: the registry listing is off; switch "Log every settings page" on to see it')
			}

			const found = findPluginsItem(registry)
			if (!found) {
				log('header: no item in the registry looks like the plugins list, so the header is left alone')
				return
			}
			key = found.key
			item = found.item
			log(`header: the plugins list item is ${key}, matched by ${found.how}`)

			screen = item.screen
			if (!screen || typeof screen.getComponent !== 'function') {
				log(`header: ${key} has no screen component, so the header is left alone`)
				return
			}
			log(`header: the plugins list route is "${String(screen.route)}"`)
		} catch (error) {
			noteError('header: reading the plugins list item', error)
			return
		}

		const replacement = {
			...item,
			screen: { ...screen, getComponent: () => wrapScreen(screen) },
		}

		try {
			taken = { key, item }
			registerSettingsItem(key, replacement)
			log(`header: ${key} now hands out the wrapped screen`)
		} catch (error) {
			taken = null
			noteError('header: taking the plugins list item', error)
			return
		}

		try {
			refreshSettings()
			log('header: settings refreshed, so the list is rebuilt with the wrapped screen')
		} catch (error) {
			noteError('header: refreshing the settings', error)
		}
		log('header: the app item is kept, so it can be put back when the plugin stops')
	}

	try {
		keep(
			cleanup,
			onSettingsModulesLoaded(() => {
				log('header: the settings modules are loaded, taking the plugins list item')
				install()
			}),
		)
	} catch (error) {
		noteError('header: waiting for the settings modules', error)
	}
}

/** The sheet itself. Called on first draw, never while the script loads. */
function buildStyles(): Record<string, any> {
	return StyleSheet.create({
		row: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: 6,
			paddingRight: 4,
		},
		pill: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: 6,
			backgroundColor: '#4752c4',
			borderRadius: 14,
			paddingHorizontal: 10,
			paddingVertical: 6,
		},
		pressed: {
			opacity: 0.7,
		},
		pillText: {
			color: '#ffffff',
			fontSize: 12,
			fontWeight: '700',
		},
		badge: {
			backgroundColor: '#ffffff',
			borderRadius: 9,
			minWidth: 18,
			height: 18,
			alignItems: 'center',
			justifyContent: 'center',
			paddingHorizontal: 4,
		},
		badgeText: {
			color: '#4752c4',
			fontSize: 11,
			fontWeight: '700',
		},
	})
}

let styles: Record<string, any> | undefined

/**
 * The styles, built the first time a header is drawn.
 *
 * Nothing may be read from the app while this script is being evaluated: a client that is not ready
 * yet throws, and a plugin that throws then is written off. So the sheet is made on first use and
 * kept, and a failure leaves an empty one rather than breaking the header.
 */
function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = buildStyles()
		} catch {
			styles = {}
		}
	}
	return styles
}
