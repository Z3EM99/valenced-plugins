/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a pill in the header of the plugins list, beside whatever the app
 * puts there itself.
 *
 * The list screen is reached by its module path, so the pill only ever exists
 * on that one screen: a plugin's own settings page is a different screen with
 * its own header, and the Browse page the + opens is another, so nothing is
 * left mounted anywhere else. On top of that the pill is drawn only while the
 * list screen is the one in front, so it goes the moment the screen is left.
 *
 * The app's own header button is never rebuilt here. The screen sets its header
 * from its own effect, so the options it sets are taken as they come and handed
 * back with the pill added in front: a function is called, an element is used
 * as it is, and either way the app's button keeps its own press and its own
 * route. Nothing about the app's route names is read at all.
 */
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { createElement, useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count, subscribe } from './flow'
import { log, noteError } from './log'
import { useSettings } from './store'

type Any = Record<string, any>

const SCREEN = 'plugins/start/settings.plugins/screens/ValencedPluginsSettingScreen.tsx'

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

/** The app's button with our pill in front of it, the pill first and the app's own second. */
function HeaderRight({ app, appProps }: { app: any; appProps?: Any }) {
	const styles = getStyles()
	const focused = (ReactNavigationNative as Any)?.useIsFocused?.() ?? true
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
	const app = options.headerRight
	return {
		...options,
		headerRight: (props: Any) =>
			createElement(HeaderRight, { app, appProps: props }),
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

/** Puts the pill beside the app's own header button, on the list screen and nowhere else. */
export function patchHeader(cleanup: (fn: () => unknown) => unknown): void {
	try {
		keep(
			cleanup,
			getModuleWithImportedPath(SCREEN, (module: Any) => {
				const Original = module?.default
				if (typeof Original !== 'function' && typeof Original !== 'object') {
					log('the plugins list screen has no component to wrap')
					return
				}

				function Wrapped(props: Any) {
					const nav = (ReactNavigationNative as Any)?.useNavigation?.()
					const installed = useRef<Any>(null)
					const restore = useRef<(() => void) | null>(null)

					// Put in place while the screen renders, so it is already there when the
					// screen's own effect sets its header: the app's button is taken as it comes.
					if (nav && typeof nav.setOptions === 'function' && installed.current !== nav) {
						restore.current?.()
						try {
							const original = nav.setOptions
							const patched = (options: Any) =>
								typeof options === 'function'
									? original.call(nav, options)
									: original.call(nav, withPill(options))
							nav.setOptions = patched
							installed.current = nav
							restore.current = () => {
								if (nav.setOptions === patched) nav.setOptions = original
							}
						} catch (error) {
							noteError('header options', error)
						}
					}

					useEffect(
						() => () => {
							restore.current?.()
							restore.current = null
							installed.current = null
						},
						[],
					)

					return createElement(Original as Any, props)
				}

				module.default = Wrapped
				log("the check pill is beside the app's own header button")

				return () => {
					if (module.default === Wrapped) module.default = Original
				}
			}),
		)
	} catch (error) {
		noteError('header lookup', error)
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
