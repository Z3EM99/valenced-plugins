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

/** What a lookup came back with, in one phrase. */
function describeResult(result: Any): string {
	if (result == null) return 'nothing'
	if (Array.isArray(result)) return `an array of ${result.length}`
	if (typeof result !== 'object') return `a ${typeof result}`
	const keys = Object.keys(result)
	return `an object with ${keys.length} keys`
}

/** The export names on a lookup result, capped. */
function exportNames(result: Any): string {
	const first = Array.isArray(result) ? result[0] : result
	if (!first || typeof first !== 'object') return 'no exports to list'
	const own = Object.keys(first)
	const inner =
		first.default && typeof first.default === 'object' ? Object.keys(first.default) : []
	const all = [...new Set([...own, ...inner.map(name => `default.${name}`)])]
	return `${all.length} export names: ${all.slice(0, 40).join(',')}${all.length > 40 ? ',…' : ''}`
}

/** Whether a value carries the settings config. */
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

/**
 * A look at where the app's settings config lives, and nothing else.
 *
 * This version changes nothing at all: no entry is taken, no screen is swapped, nothing is
 * registered and no module is forced to initialize. It only asks the client's own finders
 * what they return, with the options the finder uses by default, and writes it down.
 */
export function addEntry(cleanup: (fn: () => unknown) => unknown): void {
	try {
		const namespace = (globalThis as Any)?.valenced?.modules?.finders
		if (!namespace) {
			log('probe: valenced.modules.finders is not reachable')
		} else {
			const names = Object.keys(namespace)
			const functions = names.filter(name => {
				try {
					return typeof namespace[name] === 'function'
				} catch {
					return false
				}
			})
			log(`probe: valenced.modules.finders has ${names.length} members: ${names.join(',')}`)
			log(`probe: its functions are: ${functions.join(',') || 'none'}`)
		}
	} catch (error) {
		noteError('probe: reading valenced.modules.finders', error)
	}

	// Targeted lookups only, no options: whatever the finder does by default is what happens.
	for (const prop of CONFIG_KEYS) {
		try {
			const result = (lookupModule as Any)(withProps(prop) as Any)
			const config = configOn(result)
			log(
				`probe: lookupModule(withProps("${prop}")) with default options -> ${describeResult(result)}${
					config ? `, ${Object.keys(config).length} settings entries` : ', no settings config'
				}`,
			)
			if (result != null) log(`probe:   ${exportNames(result)}`)
		} catch (error) {
			noteError(`probe: lookupModule(withProps("${prop}"))`, error)
		}
	}

	// The same question through the client's own namespace, still with no options.
	try {
		const namespace = (globalThis as Any)?.valenced?.modules?.finders
		if (namespace && typeof namespace.lookupModule === 'function') {
			const result = namespace.lookupModule(withProps('SETTING_RENDERER_CONFIG'))
			const config = configOn(result)
			log(
				`probe: valenced.modules.finders.lookupModule with default options -> ${describeResult(result)}${
					config ? `, ${Object.keys(config).length} settings entries` : ', no settings config'
				}`,
			)
			if (result != null) log(`probe:   ${exportNames(result)}`)
		} else {
			log('probe: valenced.modules.finders.lookupModule is not callable')
		}
	} catch (error) {
		noteError('probe: valenced.modules.finders.lookupModule', error)
	}

	log('probe: this version changes nothing; the app is exactly as it made itself')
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
