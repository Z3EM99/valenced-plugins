/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a pill in the header of Settings > Plugins, the section that lists
 * every installed plugin.
 *
 * That section is not one of the items plugins can register; it belongs to the
 * app's own settings, which live in Discord's SETTING_RENDERER_CONFIG. That
 * config is a module the app exposes, and Valenced merges the plugin registry
 * over it, so a key registered there wins over the app's own entry of the same
 * name. This finds the Plugins entry in the app's config, keeps its key, and
 * registers a copy of it with only its screen wrapped: the app's screen is
 * still the app's screen, its own header button is still its own, and the only
 * thing added is the pill in front of it.
 *
 * Nothing is written until the entry has been found, the app's entry is put
 * back exactly when the plugin stops, and every step is logged.
 */
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { sConfig } from '@valenced/discord/_/modules/settings'
import { onSettingsModulesLoaded, refreshSettings } from '@valenced/discord/modules/settings'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count, subscribe } from './flow'
import { live, usable } from './live'
import { log, noteError } from './log'
import { settings, useSettings } from './store'

type Any = Record<string, any>

/** The section this goes in, as the app titles it. */
const TITLE = 'Plugins'
/** Marks the options this plugin sets itself, so they are never wrapped again. */
const OWN_OPTIONS = 'com.z3em99.plugin-manager.headerRight'

/**
 * The app's own entry, patched in place: the screen object, the getComponent it had, and how the
 * patch was made so it can be undone exactly.
 */
let taken: {
	key: string
	screen: Any
	original: () => any
	defined: boolean
	descriptor?: PropertyDescriptor
} | null = null
/** Set when the plugin stops, so a late settings load cannot change the app after that. */
let stopped = false
/** The screen component already wrapped, so a rebuild does not remount the screen. */
let wrapped: { original: any; component: any } | null = null
/** One line each for things that happen on every draw, so the log stays readable. */
const said = { screen: false, options: false, row: false, kind: '' }

/** A component React can draw: a function, or a memo/forwardRef object. */
function isComponent(value: unknown): boolean {
	if (typeof value === 'function') return true
	return typeof value === 'object' && value !== null && (value as Any).$$typeof !== undefined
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
			{createElement(AppRight, { value: app, appProps })}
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
	const kind = app == null ? 'nothing' : typeof app === 'function' ? 'function' : 'element'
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

/**
 * The pill: glass over the header, no fill of its own.
 *
 * A translucent surface with a hairline border, sized to the app's own header
 * buttons, with the label in the app's header text colour.
 */
export function Pill() {
	const styles = getStyles()
	const current = useSettings()
	const [updates, setUpdates] = useState(count())
	const [busy, setBusy] = useState(false)

	useEffect(() => subscribe(() => setUpdates(count())), [])

	if (!current.button) return null

	const label = busy ? 'Checking...' : 'Check updates'
	const Text_ = usable((Design as Any)?.Text)
	const labelProps = Text_
		? { variant: 'body-sm/semibold', color: 'text-strong' }
		: { style: styles.pillText }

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
			{Text_
				? createElement(Text_, labelProps as Any, label)
				: createElement(Text, { style: styles.pillText }, label)}
			{current.count && updates > 0 ? (
				<View style={styles.badge}>
					{Text_ ? (
						createElement(Text_, { variant: 'body-xs/semibold', color: 'text-strong' } as Any, String(updates))
					) : (
						createElement(Text, { style: styles.badgeText }, String(updates))
					)}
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
					? 'header: the plugins screen rendered with its navigation object'
					: 'header: the plugins screen rendered without a navigation object',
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
					headerRight: (props: Any) => createElement(HeaderRight, { app: null, appProps: props }),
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
				log('header: the plugins screen went away, setOptions put back')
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

/** The app's screen component, wrapped once and kept, so a rebuild does not remount it. */
function wrapScreen(getComponent: () => any): any {
	let original: any
	try {
		original = getComponent()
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

/** The app's own screen component, put back exactly as it was. */
function putBack(): void {
	if (!taken) {
		log('header: nothing was taken, so there is nothing to put back')
		return
	}
	const { key, screen, original, defined, descriptor } = taken
	taken = null
	try {
		if (defined && descriptor) Object.defineProperty(screen, 'getComponent', descriptor)
		else screen.getComponent = original
		log(`header: the app's own screen component is back on ${key}`)
	} catch (error) {
		noteError('header: putting the screen component back', error)
	}
	try {
		refreshSettings()
		log('header: settings refreshed after the restore')
	} catch (error) {
		noteError('header: refreshing the settings after the restore', error)
	}
}

/** The title the app gives an entry, whether it is a string or a hook. */
function titleOf(item: Any): string {
	try {
		if (typeof item?.useTitle === 'function') return String(item.useTitle() ?? '')
	} catch {
		return ''
	}
	if (typeof item?.title === 'string') return item.title
	return ''
}

/** Field names and kinds, no values, for the log. */
function shape(item: Any): string {
	return Object.keys(item ?? {})
		.map(name => `${name}:${Array.isArray(item[name]) ? 'array' : typeof item[name]}`)
		.join(' ')
}

/** The key names the config may be exported under. */
const CONFIG_KEYS = ['SETTING_RENDERER_CONFIG', 'settingRendererConfig', 'SettingRendererConfig']

/** The config on a module, its default, or its default's default. */
function configOn(module: Any): Any | null {
	for (const candidate of [module, module?.default, module?.default?.default]) {
		if (!candidate || typeof candidate !== 'object') continue
		for (const key of CONFIG_KEYS) {
			try {
				const value = candidate[key]
				if (value && typeof value === 'object') return value
			} catch {
				// A getter that is not ready yet.
			}
		}
	}
	return null
}

/** Whether a value is an entry for the plugins list: titled Plugins and carrying a screen. */
function looksLikePlugins(item: Any): boolean {
	if (!item || typeof item !== 'object') return false
	if (typeof item.screen?.getComponent !== 'function') return false
	return /^plugins?$/i.test(titleOf(item).trim())
}

/** The config among a module's own exports, one level in. */
function configInExports(exports: Any): Any | null {
	if (!exports || typeof exports !== 'object') return null
	const direct = configOn(exports)
	if (direct) return direct
	for (const value of Object.values(exports)) {
		if (!value || typeof value !== 'object') continue
		const nested = configOn(value)
		if (nested) return nested
		try {
			if (Object.values(value as Any).some(looksLikePlugins)) return value
		} catch {
			// Not enumerable; leave it.
		}
	}
	return null
}

/**
 * The app's settings config, tried several ways, each attempt logged with what it found.
 *
 * The sweep at the end is the one that does not depend on knowing a name: it walks the
 * modules the client has initialized and stops at the first export that holds an entry
 * titled Plugins with a screen. Because a sweep can only see modules that are already
 * initialized, the callback may arrive a moment later, so the caller is told to continue
 * from inside it.
 */
function findConfig(apply: (config: Any, route: string) => void): void {
	let settled = false
	const settle = (config: Any, route: string) => {
		if (settled) return
		settled = true
		apply(config, route)
	}

	// 0. the way Frosted Glass reaches the client: through the client's own namespace,
	// with lookupModule(filter, { initialize, cached }) and the first match taken from the result.
	try {
		const namespace = (globalThis as Any)?.valenced?.modules?.finders
		const filters = namespace?.filters
		log(
			namespace
				? `header: route 0 Frosted Glass way -> finders reachable${filters ? ' with filters' : ' without filters'}`
				: 'header: route 0 Frosted Glass way -> finders not reachable',
		)
		if (namespace && filters) {
			for (const prop of CONFIG_KEYS) {
				try {
					const result = namespace.lookupModule(filters.withProps(prop), {
						initialize: true,
						cached: false,
					})
					const first = Array.isArray(result) ? result[0] : result
					const config = configOn(first)
					log(
						`header: route 0 withProps("${prop}") -> ${config ? `${Object.keys(config).length} entries` : 'nothing'}`,
					)
					if (config) return settle(config, `Frosted Glass route, withProps("${prop}")`)
				} catch (error) {
					log(`header: route 0 withProps("${prop}") -> threw`)
				}
			}
		}
	} catch (error) {
		log('header: route 0 Frosted Glass way -> threw')
	}

	// 1. by the prop the app itself looks for, in each spelling.
	for (const prop of CONFIG_KEYS) {
		try {
			const result = (lookupModule as Any)(withProps(prop) as Any, {
				initialize: true,
				cached: false,
			})
			const module = Array.isArray(result) ? result[0] : result
			const config = configOn(module)
			log(`header: route 1 withProps("${prop}") -> ${config ? `${Object.keys(config).length} entries` : 'nothing'}`)
			if (config) return settle(config, `withProps("${prop}")`)
		} catch (error) {
			log(`header: route 1 withProps("${prop}") -> threw`)
		}
	}

	// 2. by the member's own name, and by an accessor of that name.
	for (const name of [...CONFIG_KEYS, 'getSettingRendererConfig']) {
		try {
			const result = (lookupModule as Any)(withName(name) as Any, {
				initialize: true,
				cached: false,
			})
			const module = Array.isArray(result) ? result[0] : result
			let config = configOn(module)
			if (!config && typeof module?.[name] === 'function') {
				try {
					const value = module[name]()
					if (value && typeof value === 'object') config = value
				} catch {
					// An accessor that needs its own module first.
				}
			}
			log(`header: route 2 withName("${name}") -> ${config ? `${Object.keys(config).length} entries` : 'nothing'}`)
			if (config) return settle(config, `withName("${name}")`)
		} catch (error) {
			log(`header: route 2 withName("${name}") -> threw`)
		}
	}

	// 3. the sweep: any initialized module whose exports hold a Plugins entry.
	let inspected = 0
	try {
		const unsubscribe = getModules(
			withProps() as Any,
			(exports: Any, id: Any) => {
				inspected += 1
				if (settled || stopped) return
				const config = configInExports(exports)
				if (config) {
					log(`header: route 3 sweep -> ${Object.keys(config).length} entries in module ${String(id)} after ${inspected} modules`)
					settle(config, `sweep (module ${String(id)})`)
				}
			},
			{ max: 4000 } as Any,
		)
		log(`header: route 3 sweep -> started, watching up to 4000 modules`)
		if (typeof unsubscribe === 'function') cleanupLater(unsubscribe)
	} catch (error) {
		log('header: route 3 sweep -> could not start')
	}

	// The sweep may already have found it, or the plugin may have stopped.
	if (settled) return

	// 4. through the app's own plugin internals, if it carries a settings accessor.
	try {
		const internal = (globalThis as Any)?.valenced?.hidden?.plugins?.internal
		if (internal && typeof internal === 'object') {
			const names = Object.keys(internal).filter(name => /setting|config|registry/i.test(name))
			log(`header: route 4 app internals -> ${names.length ? names.join(',') : 'no settings accessor'}`)
			for (const name of names) {
				try {
					const value = typeof internal[name] === 'function' ? internal[name]() : internal[name]
					if (value && typeof value === 'object' && Object.values(value).some(looksLikePlugins)) {
						log(`header: route 4 found the config at ${name}`)
						return settle(value, `app internals ${name}`)
					}
				} catch {
					// Not that one.
				}
			}
		} else {
			log('header: route 4 app internals -> not reachable')
		}
	} catch (error) {
		log('header: route 4 app internals -> threw')
	}

	if (settled) return

	// 5. through the plugin registry's own Valenced entry.
	try {
		const registry = live(sConfig) as Any
		const entry = registry?.Valenced
		const screen = entry?.screen
		const module = typeof screen?.getComponent === 'function' ? screen.getComponent() : undefined
		const config = configOn(module) ?? configInExports(module)
		log(`header: route 5 through the Valenced entry -> ${config ? `${Object.keys(config).length} entries` : 'nothing'}`)
		if (config) return settle(config, 'the Valenced entry')
	} catch (error) {
		log('header: route 5 through the Valenced entry -> threw')
	}

	if (settled) return

	// Nothing worked: say what the plugin can actually call, and leave the app alone.
	try {
		const namespace = (globalThis as Any)?.valenced?.modules?.finders
		const helpers = namespace ? Object.keys(namespace).join(',') : 'not reachable'
		log(`header: no route found the app settings config; module helpers available: ${helpers}`)
	} catch {
		log('header: no route found the app settings config')
	}
}

/** Unsubscribes a sweep when the plugin stops, without holding up the stop. */
let lateCleanups: Array<() => void> = []
function cleanupLater(fn: () => void): void {
	lateCleanups.push(fn)
}

/** Adds the pill to the header of Settings > Plugins, once, and never rebuilds the app's button. */
export function addEntry(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	cleanup(() => {
		stopped = true
		log('header: the plugin is stopping, putting the app back')
		for (const off of lateCleanups) {
			try {
				off()
			} catch {
				// A sweep that had already ended.
			}
		}
		lateCleanups = []
		putBack()
	})

	const install = () => {
		if (stopped) {
			log('header: the plugin has stopped, so the app is left untouched')
			return
		}
		if (taken) {
			log('header: the entry is already taken, nothing more to do')
			return
		}

		const apply = (config: Any, route: string) => {
			if (stopped || taken) return
			let key = ''
			let entry: Any
			let screen: Any
			try {
				const entries = Object.entries(config) as Array<[string, Any]>
				log(`header: using the config from ${route}, ${entries.length} entries`)

				const registry = live(sConfig) as Any
				if (settings().registryDump) {
					log(`header: listing ${Math.min(entries.length, 80)} of ${entries.length} entries`)
					entries.slice(0, 80).forEach(([name, item], index) => {
						log(
							`header: entry[${index}] key=${name} type=${String(item?.type)} title=${titleOf(item)} ${shape(item)}`,
						)
					})
				} else {
					log('header: the config listing is off; switch "Log every settings page" on to see it')
				}

				const titled = entries.filter(([, item]) => /^plugins?$/i.test(titleOf(item).trim()))
				log(`header: ${titled.length} entries are titled "${TITLE}"`)
				for (const [name, item] of titled) {
					log(`header: candidate key=${name} type=${String(item?.type)} title=${titleOf(item)} ${shape(item)}`)
				}

				const withScreen = titled.filter(([, item]) => typeof item?.screen?.getComponent === 'function')
				const chosen = withScreen[0] ?? titled[0]
				if (!chosen) {
					log(`header: no entry titled "${TITLE}" in the app settings config, so the header is left alone`)
					return
				}
				key = chosen[0]
				entry = chosen[1]
				log(`header: taking "${TITLE}" at ${key}`)

				screen = entry.screen
				if (!screen || typeof screen.getComponent !== 'function') {
					log(`header: ${key} has no screen component, so the header is left alone`)
					return
				}
				log(`header: the route is "${String(screen.route)}"`)
				if (registry == null) log('header: the plugin registry is not reachable, patching anyway')
			} catch (error) {
				noteError('header: reading the app settings config', error)
				return
			}

			// The app's own entry object, patched in place: nothing is copied, so every other
			// field keeps its identity and the navigator sees the entry it built itself.
			const original = screen.getComponent
			const patched = () => wrapScreen(original)
			try {
				screen.getComponent = patched
				if (screen.getComponent !== patched) {
					throw new Error('the property did not take the new value')
				}
				taken = { key, screen, original, defined: false }
				log(`header: ${key} now hands out the wrapped screen, patched in place`)
			} catch (assignError) {
				try {
					const descriptor = Object.getOwnPropertyDescriptor(screen, 'getComponent')
					Object.defineProperty(screen, 'getComponent', {
						...(descriptor ?? { configurable: true, enumerable: true }),
						value: patched,
						writable: true,
					})
					taken = { key, screen, original, defined: true, descriptor }
					log(`header: ${key} now hands out the wrapped screen, property defined`)
				} catch (defineError) {
					taken = null
					noteError('header: patching the entry in place', defineError)
					log('header: the entry cannot be patched, so it is left exactly as it is')
					return
				}
			}

			try {
				refreshSettings()
				log('header: settings refreshed, so the Plugins section is rebuilt with the wrapped screen')
			} catch (error) {
				noteError('header: refreshing the settings', error)
			}
		}

		try {
			findConfig(apply)
		} catch (error) {
			noteError('header: finding the app settings config', error)
		}
	}

	try {
		keep(
			cleanup,
			onSettingsModulesLoaded(() => {
				log('header: the settings modules are loaded, looking for the Plugins section')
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
			gap: 8,
			paddingRight: 4,
		},
		// Glass: a translucent surface with a hairline edge, the size of the app's header buttons.
		pill: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: 6,
			height: 32,
			paddingHorizontal: 12,
			borderRadius: 16,
			backgroundColor: 'rgba(255, 255, 255, 0.12)',
			borderWidth: StyleSheet.hairlineWidth,
			borderColor: 'rgba(255, 255, 255, 0.24)',
		},
		pressed: {
			backgroundColor: 'rgba(255, 255, 255, 0.20)',
		},
		pillText: {
			color: '#ffffff',
			fontSize: 13,
			fontWeight: '600',
		},
		badge: {
			minWidth: 18,
			height: 18,
			paddingHorizontal: 4,
			borderRadius: 9,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: 'rgba(255, 255, 255, 0.18)',
		},
		badgeText: {
			color: '#ffffff',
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
