/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The way in: a pill in the header of the plugins list, right after the title
 * and before the gear.
 *
 * The list screen is reached by its module path, so the pill only ever exists
 * on that one screen: a plugin's own settings page is a different screen with
 * its own header, and the Browse page the + opens is another, so nothing is
 * left mounted anywhere else. On top of that the pill is drawn only while the
 * list screen is the one in front, so it goes the moment the screen is left.
 */
import { getAssetIdByName } from '@valenced/assets'
import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { createElement, useEffect, useLayoutEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count, subscribe } from './flow'
import { log, noteError } from './log'
import { useSettings } from './store'

type Any = Record<string, any>

const SCREEN = 'plugins/start/settings.plugins/screens/ValencedPluginsSettingScreen.tsx'
const CONSTANTS = 'plugins/start/settings.plugins/constants.ts'

/** Hands the app's unpatch to the plugin only when the app actually gave one back. */
function keep(cleanup: (fn: () => unknown) => unknown, unpatch: unknown): void {
	if (typeof unpatch === 'function') cleanup(unpatch as () => unknown)
}

/** Where the gear goes: read from the app's own route names, never guessed. */
let advancedRoute: string | undefined

function readAdvancedRoute(cleanup: (fn: () => unknown) => unknown): void {
	try {
		keep(
			cleanup,
			getModuleWithImportedPath(CONSTANTS, (module: Any) => {
				const Setting = module?.Setting
				const RouteNames = module?.RouteNames
				const key = Setting?.ValencedPluginsAdvanced
				const name = key !== undefined ? RouteNames?.[key] : undefined
				if (typeof name === 'string') advancedRoute = name
				log(
					name
						? `the gear opens ${name}`
						: 'the advanced route name was not found, the header is left alone',
				)
			}),
		)
	} catch (error) {
		noteError('route names', error)
	}
}

function Gear({ nav }: { nav: Any }) {
	const icon = getAssetIdByName('SettingsIcon')
	if (!advancedRoute || !icon) return null
	return (
		<Design.IconButton
			accessibilityLabel="Plugin settings"
			variant="secondary"
			size="md"
			icon={icon}
			onPress={() => nav?.navigate?.(advancedRoute as string)}
		/>
	)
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

function HeaderRight({ nav, focused }: { nav: Any; focused: boolean }) {
	const styles = getStyles()
	return (
		<View style={styles.row}>
			{focused ? <Pill /> : null}
			<Gear nav={nav} />
		</View>
	)
}

/** Puts the pill in the list screen's header, and nowhere else. */
export function patchHeader(cleanup: (fn: () => unknown) => unknown): void {
	readAdvancedRoute(cleanup)

	// The header's own right side carries the gear, and losing it would take the
	// repository settings away, so the pill is only added when the gear can be
	// put back beside it.
	if (!advancedRoute) {
		log('the gear has nowhere to go, so the header is left exactly as it is')
		return
	}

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
					const focused =
						(ReactNavigationNative as Any)?.useIsFocused?.() ?? true

					useLayoutEffect(() => {
						if (!nav?.setOptions) return
						nav.setOptions({
							headerRight: () =>
								createElement(HeaderRight, { nav, focused }),
						})
					}, [nav, focused])

					return createElement(Original as Any, props)
				}

				module.default = Wrapped
				log('the check pill is in the plugins list header')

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
