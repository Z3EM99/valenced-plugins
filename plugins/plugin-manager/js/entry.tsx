/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a small glass button over the Plugins page, the settings section
 * that lists every installed plugin.
 *
 * That page is an entry in the app's settings config, which lives on a module the app itself
 * reaches with withProps("SETTING_RENDERER_CONFIG"). This plugin looks for it with the finder's
 * own default options and never asks it to initialize: forcing that module to initialize is what
 * took the app's settings navigator down in 1.0.13 and 1.0.15. So it looks once the settings
 * modules say they are loaded, then again every three seconds, up to forty times, and gives up
 * quietly if the config never appears. The app's own entry is then patched in place: only
 * getComponent on its own screen object is swapped, nothing is copied, and the original function
 * goes back when the plugin stops.
 *
 * The wrapper it puts in place calls NO hooks at all. If the navigator calls a screen during its
 * own render, a wrapper that owned hooks would add them to the navigator's hook list and break
 * it. This one only returns elements: the app's screen, untouched, with one extra child that is
 * a component of its own and owns every hook it needs.
 */
import { Design } from '@valenced/discord/design'
import { sConfig } from '@valenced/discord/_/modules/settings'
import { onSettingsModulesLoaded, registerSettingsItem } from '@valenced/discord/modules/settings'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count } from './flow'
import { live, usable } from './live'
import { log, noteError } from './log'
import { settings, useSettings } from './store'

type Any = Record<string, any>

/** The section this goes over, as the app titles it. */
const TITLE = 'Plugins'
/** The prop the app's own settings config is exported under, in each spelling worth trying. */
const CONFIG_KEYS = ['SETTING_RENDERER_CONFIG', 'settingRendererConfig', 'SettingRendererConfig']

/**
 * What was registered over the app's own entry: the key, and the value the plugin registry held
 * for it before, so the app's entry can be put back exactly as it was.
 */
let taken: {
	key: string
	previous: Any
} | null = null
/** Set when the plugin stops, so a late settings load cannot change the app after that. */
let stopped = false
/** The screen component already wrapped, so a rebuild does not remount the screen. */
let wrapped: { original: any; component: any } | null = null
/** One line for the first draw, so the log shows the wrapper took effect. */
let drew = false
/**
 * Set when anything in the header work went wrong: the app's own screen is put back and the
 * wrapper stops adding anything, so the page is exactly the app's own from then on.
 */
let killed = false
/** The error boundary class, made once on first use from the app's own React. */
let boundary: any = null
/** Marks the header options this plugin made itself, so they are never wrapped twice. */
const OWN_OPTIONS = 'valencedHeaderPill'
/** What the app last set as its header right, so the log says it once per kind. */
const said: { options?: boolean; kind?: string } = {}
/**
 * The app's navigation library, asked for at draw time and never at load time.
 * It is only needed when a page hands over no navigation object of its own.
 */
function navigationLibrary(): Any | undefined {
	try {
		const held = (globalThis as Any)?.ReactNavigationNative
		if (held && typeof held === 'object') return held
	} catch {
		// Nothing to fall back to.
	}
	try {
		const modules = (globalThis as Any)?.valenced?.modules
		const found = modules?.finders?.lookupModule?.(modules?.finders?.filters?.withProps?.('NavigationContainer'))
		const first = Array.isArray(found) ? found[0] : found
		return first ?? undefined
	} catch {
		return undefined
	}
}

/** A component React can draw: a function, or a memo/forwardRef object. */
function isComponent(value: unknown): boolean {
	if (typeof value === 'function') return true
	return typeof value === 'object' && value !== null && (value as Any).$$typeof !== undefined
}

/**
 * The kill switch: one line in the log, the app's own screen put straight back, and nothing
 * more added to the page. Everything that can go wrong in the header work comes through here.
 */
function failClosed(where: string, error?: unknown): void {
	if (killed) return
	killed = true
	try {
		if (error !== undefined) noteError(`header: ${where}`, error)
		else log(`header: ${where}, so the page is the app's own again`)
	} catch {
		// Nothing to log to.
	}
	if (!taken) return
	try {
		putBack()
	} catch {
		// The put back logs its own failure.
	}
}

/**
 * An error boundary for the pill, made on first use out of the app's own React.
 *
 * A render error in the pill is caught here instead of reaching the page, and it trips the kill
 * switch so the app's own screen goes back. Nothing is built while the script loads.
 */
function boundaryClass(): any {
	if (boundary) return boundary
	try {
		const React = (globalThis as Any)?.valenced?.react?.React
		const Base = React?.Component
		if (typeof Base !== 'function') return null
		class PillBoundary extends Base {
			static getDerivedStateFromError() {
				return { failed: true }
			}
			constructor(props: Any) {
				super(props)
				this.state = { failed: false }
			}
			componentDidCatch(error: Any) {
				failClosed('the pill could not draw', error)
			}
			render() {
				return this.state?.failed ? null : (this.props?.children ?? null)
			}
		}
		boundary = PillBoundary
		return boundary
	} catch {
		return null
	}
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

/** The glass pill: compact, translucent, no shadow, the height of the header's own buttons. */
function Pill() {
	const styles = getStyles()
	const current = useSettings()
	const [busy, setBusy] = useState(false)
	const [updates, setUpdates] = useState(count())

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
				log('pill: pressed')
				void check(true).finally(() => {
					setUpdates(count())
					setBusy(false)
				})
			}}
			style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
		>
			{Text_
				? createElement(
						Text_,
						{ variant: 'body-sm/semibold', color: 'text-strong' } as Any,
						label,
					)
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

/** The pill with the app's own header button beside it: the pill first, the app's own second. */
function HeaderRow({ app, appProps }: { app: any; appProps?: Any }) {
	const styles = getStyles()
	const Guard = boundaryClass()
	const pill = Guard ? createElement(Guard, null, createElement(Pill)) : createElement(Pill)
	return (
		<View style={styles.row}>
			<View style={styles.pillSlot}>{pill}</View>
			{createElement(AppRight, { value: app, appProps })}
		</View>
	)
}

/** The options the app set, given back with the pill added in front of its own header button. */
function withPill(options: Any): Any {
	if (!options || typeof options !== 'object' || !('headerRight' in options)) return options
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
		headerRight: (props: Any) => {
			try {
				return createElement(HeaderRow, { app, appProps: props })
			} catch (error) {
				failClosed('building the header row', error)
				// The app's own button, untouched, rather than nothing.
				if (app == null) return null
				if (typeof app === 'function') return createElement(app, props ?? null)
				return app
			}
		},
	}
}

/**
 * The pill in the page's own header, beside the app's settings button.
 *
 * This is a component of its own, so every hook it needs lives here. It puts the pill into the
 * header through the navigation object the screen was given, which is what makes the pill sit in
 * the header row beside the gear rather than floating over the page body - and it means the pill
 * follows the header, including when a header hides on scroll.
 */
function HeaderPill({ navigation }: { navigation?: Any }) {
	const installed = useRef<Any>(null)
	const restore = useRef<(() => void) | null>(null)

	useLayoutEffect(() => {
		let nav = navigation
		if (!nav || typeof nav.setOptions !== 'function') {
			try {
				nav = navigationLibrary()?.useNavigation?.()
			} catch {
				nav = undefined
			}
		}
		if (!nav || typeof nav.setOptions !== 'function') {
			// Fail closed: with no way to reach the header, the page goes back to the app's own.
			failClosed('this page has no navigation object to put the pill in')
			return
		}
		if (installed.current === nav) return

		restore.current?.()
		try {
			const original = nav.setOptions
			// Both forms the app may use: a plain options object, or an updater that returns one.
			const patched = (options: Any) =>
				typeof options === 'function'
					? original.call(nav, (previous: Any) => withPill(options(previous)))
					: original.call(nav, withPill(options))
			nav.setOptions = patched
			installed.current = nav
			restore.current = () => {
				if (nav.setOptions === patched) nav.setOptions = original
			}
			log('header: the pill is going into this page header, beside the app button')
			// In case the page never sets a header right of its own.
			patched({ headerRight: (props: Any) => createElement(HeaderRow, { app: null, appProps: props }), [OWN_OPTIONS]: true })
		} catch (error) {
			noteError('header: putting the pill in the header', error)
		}
	}, [navigation])

	useEffect(
		() => () => {
			restore.current?.()
			restore.current = null
			installed.current = null
			log('header: the page went away, its header is the app\'s again')
		},
		[],
	)

	return null
}

/**
 * The app's screen, with the pill put into its header.
 *
 * Not one hook: this is a plain function that returns the app's screen as an element, with one
 * more child next to it. Everything with hooks lives in HeaderPill, so a navigator that calls a
 * screen during its own render sees no new hooks from us.
 */
function makeScreen(Original: any) {
	return function WithHeaderPill(props: Any) {
		// Props may arrive missing when the navigator calls a screen as a plain function.
		const given = props && typeof props === 'object' ? props : {}
		// After a failure the page is the app's own: the app's screen and nothing else.
		if (killed) return createElement(Original as Any, given)
		try {
			if (!drew) {
				drew = true
				log('wrapper: the Plugins page is being drawn through the wrapper')
			}
			// The self-check, before anything is drawn: the app's own component has to exist
			// and has to make an element, or nothing of ours goes near the page.
			if (!isComponent(Original)) {
				failClosed('the app screen is not a component')
				return null
			}
			let child: any
			try {
				child = createElement(Original as Any, given)
			} catch (error) {
				failClosed('the app screen could not be made into an element', error)
				return null
			}
			if (!child) {
				failClosed('the app screen made nothing to draw')
				return null
			}
			return createElement(
				View,
				{ style: { flex: 1 } },
				child,
				createElement(HeaderPill, { navigation: (given as Any).navigation }),
			)
		} catch (error) {
			failClosed('drawing the Plugins page', error)
			try {
				return createElement(Original as Any, given)
			} catch {
				return null
			}
		}
	}
}

/** The app's screen component, wrapped once and kept, so a rebuild does not remount it. */
function wrapScreen(getComponent: () => any): any {
	let original: any
	try {
		original = getComponent()
	} catch (error) {
		// The app's own component threw: stop adding anything to it and let the app's own
		// entry (already put back by the kill switch) be used from now on.
		failClosed('the app screen could not be read', error)
		return undefined
	}
	if (!isComponent(original)) {
		failClosed('the app screen is not a component')
		return original
	}
	if (wrapped && wrapped.original === original) return wrapped.component
	wrapped = { original, component: makeScreen(original) }
	return wrapped.component
}

/** The app's own entry, put back exactly as it was in the plugin registry. */
function putBack(): void {
	if (!taken) {
		log('header: nothing was registered, so there is nothing to put back')
		return
	}
	const { key, previous } = taken
	taken = null
	try {
		if (previous !== undefined) {
			registerSettingsItem(key, previous)
			log(`header: the app's own entry is back at ${key}`)
		} else {
			// Nothing of the app's was there: our key comes straight back out.
			const registry = live(sConfig) as Any
			if (registry) delete registry[key]
			log(`header: our entry is out of the registry at ${key}`)
		}
	} catch (error) {
		noteError('header: putting the entry back', error)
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

/** How many times the app settings config is looked for before the plugin gives up. */
const ATTEMPT_LIMIT = 40
/** How often those attempts are made. */
const ATTEMPT_EVERY_MS = 3000

/** The retry timer, cleared on stop and as soon as the config is found. */
let timer: ReturnType<typeof setInterval> | null = null
/** How many attempts have been made. */
let tries = 0

/** Stops the retries, if any are running. */
function stopTrying(): void {
	if (timer === null) return
	try {
		clearInterval(timer)
	} catch {
		// Nothing to clear.
	}
	timer = null
}

/** Puts the glass button over the Plugins page, once, and never rebuilds the app's own UI. */export function addEntry(cleanup: (fn: () => unknown) => unknown): void {
	stopped = false
	killed = false
	tries = 0
	stopTrying()
	cleanup(() => {
		stopped = true
		stopTrying()
		log('header: the plugin is stopping, putting the app back')
		putBack()
	})

	/**
	 * One look for the app's settings config, with the finder's own default options.
	 * Nothing is forced to initialize: asking for that is what the last build did, and it
	 * took the settings navigator down with it.
	 */
	const look = (verbose: boolean): { config: Any; foundBy: string } | null => {
		const namespace = (globalThis as Any)?.valenced?.modules?.finders
		const finders = namespace ?? { lookupModule, filters: { withProps } }
		const filters = finders.filters ?? { withProps }
		for (const prop of CONFIG_KEYS) {
			try {
				const result = finders.lookupModule(filters.withProps(prop))
				const first = Array.isArray(result) ? result[0] : result
				const found = configOn(first)
				if (verbose || found) {
					log(
						`header: lookupModule(withProps("${prop}")) -> ${
							Array.isArray(result) ? `an array of ${result.length}` : String(typeof result)
						}${found ? `, ${Object.keys(found).length} settings entries` : ', no settings config'}`,
					)
				}
				if (found) return { config: found, foundBy: prop }
			} catch {
				if (verbose) log(`header: lookupModule(withProps("${prop}")) -> threw`)
			}
		}
		return null
	}

	/** Patches the app's own entry in place, once the config is there. */
	const apply = (config: Any): void => {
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
				log(`header: no entry titled "${TITLE}", so nothing is registered`)
				return
			}
			key = chosen[0]
			entry = chosen[1]
			log(`header: the entry was found at ${key}`)

			screen = entry.screen
			if (!screen || typeof screen.getComponent !== 'function') {
				log(`header: ${key} has no screen component, so nothing is registered`)
				return
			}
			log(`header: the route is "${String(screen.route)}"`)
		} catch (error) {
			noteError('header: reading the app settings config', error)
			return
		}

		if (taken) {
			if (taken.key === key) {
				log('header: our entry is already registered, nothing more to do')
				return
			}
			log('header: a different entry was registered before, so it is put back first')
			putBack()
		}

		// A copy of the app's own entry, every field carried over as it is - getters, hidden and
		// read-only fields included - with only the screen replaced by one that hands out the
		// wrapper. The app's own object is never touched.
		let copy: Any
		try {
			const screenCopy = Object.create(
				Object.getPrototypeOf(screen) ?? Object.prototype,
				{
					...Object.getOwnPropertyDescriptors(screen),
					getComponent: {
						// A function of its own, so the app's screen object is never handed over.
						value: () => wrapScreen(() => screen.getComponent()),
						writable: true,
						enumerable: true,
						configurable: true,
					},
				},
			)
			copy = Object.create(Object.getPrototypeOf(entry) ?? Object.prototype, {
				...Object.getOwnPropertyDescriptors(entry),
				screen: { value: screenCopy, writable: true, enumerable: true, configurable: true },
			})
			if (!copy || typeof copy.screen?.getComponent !== 'function') {
				throw new Error('the copy came out without a screen')
			}
		} catch (error) {
			noteError('header: copying the entry', error)
			log('header: the entry could not be copied, so nothing is registered')
			return
		}

		// The value the registry held for this key before us, so it can go back untouched.
		let previous: Any
		try {
			const registry = live(sConfig) as Any
			previous = registry ? registry[key] : undefined
		} catch {
			previous = undefined
		}

		try {
			taken = { key, previous }
			registerSettingsItem(key, copy)
			log(`header: registered our copy at ${key}, the app's own entry is untouched`)
			log('header: refreshSettings was never called, so the app rebuilds the settings list itself')
			log('header: the pill appears the next time the settings list is built')
		} catch (error) {
			taken = null
			noteError('header: registering the entry', error)
		}
	}

	/** One attempt: look, then patch if it is there. A throw ends the retries. */
	const attempt = (): void => {
		try {
			if (stopped || killed || taken || tries >= ATTEMPT_LIMIT) {
				stopTrying()
				return
			}
			tries += 1
			const found = look(tries === 1 || tries % 10 === 0)
			if (found) {
				stopTrying()
				log(`header: attempt ${tries} found the app settings config through withProps("${found.foundBy}")`)
				apply(found.config)
				return
			}
			if (tries >= ATTEMPT_LIMIT) {
				stopTrying()
				log(`header: all ${ATTEMPT_LIMIT} attempts missed, so the app settings config never appeared without forcing it`)
				return
			}
			if (tries === 1 || tries % 10 === 0) {
				log(`header: attempt ${tries}, the settings config is not there yet`)
			}
		} catch (error) {
			stopTrying()
			noteError(`header: attempt ${tries} threw, so the retries stop`, error)
		}
	}

	try {
		keep(
			cleanup,
			onSettingsModulesLoaded(() => {
				log('header: the settings modules are loaded, looking for the Plugins section')
				attempt()
				if (taken || killed || stopped) return
				try {
					timer = setInterval(attempt, ATTEMPT_EVERY_MS)
				} catch (error) {
					noteError('header: starting the retries', error)
				}
			}),
		)
	} catch (error) {
		noteError('header: waiting for the settings modules', error)
	}
}

/** The pill's own styles. Built once, on first use, never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = StyleSheet.create({
				// The header row: the pill first, the app's own button beside it, both centred.
				// No padding on the right, so the app's own button stays exactly where the
				// header put it and the pill sits in the space to its left.
				row: {
					flexDirection: 'row',
					alignItems: 'center',
				},
				pillSlot: {
					marginRight: 8,
				},
				// Glass: a translucent surface with a hairline edge, the height of a header button.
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
		} catch {
			styles = {}
		}
	}
	return styles
}
