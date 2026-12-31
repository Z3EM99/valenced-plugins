/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a pill in the header of Settings > Plugins, the section that lists
 * every installed plugin.
 *
 * That section is an entry in the app's settings config, which lives on a module the app
 * itself reaches with withProps("SETTING_RENDERER_CONFIG"). The lookup has to pass
 * { initialize: true, cached: false } - without it the finder answers with an empty array -
 * and that is the only lookup this plugin makes: one call, three spellings of the prop, no
 * sweep and nothing that would initialize the module registry.
 *
 * Once the config is in hand the app's own entry is patched in place: only getComponent on
 * its own screen object is swapped, nothing is copied, every other field keeps its identity,
 * and the original function is put back when the plugin stops.
 */
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { onSettingsModulesLoaded, refreshSettings } from '@valenced/discord/modules/settings'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count, subscribe } from './flow'
import { live, usable } from './live'
import { log, noteError } from './log'
import { settings, useSettings } from './store'

type Any = Record<string, any>

/** The section this goes in, as the app titles it. */
const TITLE = 'Plugins'
/** The prop the app's own settings config is exported under, in each spelling worth trying. */
const CONFIG_KEYS = ['SETTING_RENDERER_CONFIG', 'settingRendererConfig', 'SettingRendererConfig']
/** Marks the options this plugin sets itself, so they are never wrapped again. */
const OWN_OPTIONS = 'com.z3em99.plugin-manager.headerRight'

/**
 * The app's own entry, patched in place: the screen object, the getComponent it had, and how
 * the patch was made, so it can be undone exactly.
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
 * A translucent surface with a hairline border, sized to the app's own header buttons, with the
 * label in the app's header text colour.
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
				? createElement(Text_, { variant: 'body-sm/semibold', color: 'text-strong' } as Any, label)
				: createElement(Text, { style: styles.pillText }, label)}
			{current.count && updates > 0 ? (
				<View style={styles.badge}>
					{Text_
						? createElement(
								Text_,
								{ variant: 'body-xs/semibold', color: 'text-strong' } as Any,
								String(updates),
							)
						: createElement(Text, { style: styles.badgeText }, String(updates))}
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

/** The config on a lookup result: the module itself, its default, or its default's default. */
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

/** Adds the pill to the header of Settings > Plugins, once, and never rebuilds the app's button. */
export function addEntry(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	cleanup(() => {
		stopped = true
		log('header: the plugin is stopping, putting the app back')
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

		// The one lookup: the app's own prop, with the options the app's own finder needs.
		let config: Any | null = null
		let foundBy = ''
		try {
			const namespace = (globalThis as Any)?.valenced?.modules?.finders
			const finders = namespace ?? { lookupModule, filters: { withProps } }
			const filters = finders.filters ?? { withProps }
			for (const prop of CONFIG_KEYS) {
				try {
					const result = finders.lookupModule(filters.withProps(prop), {
						initialize: true,
						cached: false,
					})
					const first = Array.isArray(result) ? result[0] : result
					const found = configOn(first)
					log(
						`header: lookupModule(withProps("${prop}")) -> ${
							Array.isArray(result) ? `an array of ${result.length}` : String(typeof result)
						}${found ? `, ${Object.keys(found).length} settings entries` : ', no settings config'}`,
					)
					if (found) {
						config = found
						foundBy = prop
						break
					}
				} catch (error) {
					log(`header: lookupModule(withProps("${prop}")) -> threw`)
				}
			}
		} catch (error) {
			noteError('header: looking up the app settings config', error)
		}

		if (!config) {
			log('header: the app settings config was not found, so nothing is changed')
			return
		}
		log(`header: the app settings config came from withProps("${foundBy}")`)

		let key = ''
		let entry: Any
		let screen: Any
		try {
			const entries = Object.entries(config) as Array<[string, Any]>
			if (settings().registryDump) {
				log(`header: listing ${Math.min(entries.length, 80)} of ${entries.length} entries`)
				entries.slice(0, 80).forEach(([name, item], index) => {
					log(
						`header: entry[${index}] key=${name} type=${String(item?.type)} title=${titleOf(item)} ${shape(item)}`,
					)
				})
			}

			const titled = entries.filter(([, item]) => /^plugins?$/i.test(titleOf(item).trim()))
			log(`header: ${titled.length} entries are titled "${TITLE}"`)
			for (const [name, item] of titled) {
				log(`header: candidate key=${name} type=${String(item?.type)} title=${titleOf(item)} ${shape(item)}`)
			}

			const withScreen = titled.filter(([, item]) => typeof item?.screen?.getComponent === 'function')
			const chosen = withScreen[0] ?? titled[0]
			if (!chosen) {
				log(`header: no entry titled "${TITLE}", so the header is left alone`)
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
		} catch (error) {
			noteError('header: reading the app settings config', error)
			return
		}

		// The app's own entry object, patched in place: nothing is copied, so every other field
		// keeps its identity and the navigator sees the entry it built itself.
		const original = screen.getComponent
		const patched = () => wrapScreen(original)
		try {
			screen.getComponent = patched
			if (screen.getComponent !== patched) throw new Error('the property did not take the new value')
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
