/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Our own page: the app's real Plugins list, drawn by the app itself through
 * pluginSettings.PluginsPage, with our check button in the header.
 *
 * Nothing of the app's is read, copied, patched or wrapped here. The page is rendered with a
 * match, and the app's own Plugins page only sets its own header button when it is rendered
 * without one (ValencedPluginsSettingScreen.tsx: useLayoutEffect(() => { if (!match)
 * navigation.setOptions({ headerRight: () => <HeaderButton/> }) })). So the header slot on this
 * page is empty and ours to fill, with our own setOptions on our own screen.
 */
import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { createElement, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { check, count } from './flow'
import { usable } from './live'
import { log, noteError } from './log'
import { useSettings } from './store'

type Any = Record<string, any>

/** The app's plugin settings API, kept from start, so the page can be drawn from it. */
let pluginSettingsApi: Any = null

/** Keeps the API the app handed to start. Called once, from start. */
export function bindPluginSettings(api: Any): void {
	pluginSettingsApi = api
}

/** What the app's plugin settings object exposes, for the log when it is not what we expect. */
export function pluginSettingsKeys(): string {
	try {
		const api = pluginSettingsApi
		return api ? Object.keys(api).join(' ') : 'nothing'
	} catch {
		return 'nothing'
	}
}

/** The app's own Plugins page component, or undefined on a build that does not have it. */
export function pluginsPage(): Any {
	try {
		return pluginSettingsApi?.PluginsPage ?? undefined
	} catch {
		return undefined
	}
}

/** Our styles. Built on first use, never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = StyleSheet.create({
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

/** The error boundary for the pill, made on first use from the app's own React. */
let boundary: any = null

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
				noteError('pill: it could not draw', error)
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

/** The glass pill: compact, translucent, no shadow, the height of the header's own buttons. */
function Pill() {
	const styles = getStyles()
	const current = useSettings()
	const [busy, setBusy] = useState(false)
	const [updates, setUpdates] = useState(count())

	const label = busy ? 'Checking...' : 'Check updates'
	const Text_ = usable((Design as Any)?.Text)

	return createElement(
		Pressable,
		{
			accessibilityRole: 'button',
			accessibilityLabel: 'Check for updates',
			hitSlop: 8,
			onPress: () => {
				if (busy) return
				setBusy(true)
				log('pill: pressed')
				void check(true).finally(() => {
					setUpdates(count())
					setBusy(false)
				})
			},
			style: ({ pressed }: Any) => [styles.pill, pressed && styles.pressed],
		},
		Text_
			? createElement(Text_, { variant: 'body-sm/semibold', color: 'text-strong' } as Any, label)
			: createElement(Text, { style: styles.pillText }, label),
		current.count && updates > 0
			? createElement(
					View,
					{ style: styles.badge },
					Text_
						? createElement(Text_, { variant: 'body-xs/semibold', color: 'text-strong' } as Any, String(updates))
						: createElement(Text, { style: styles.badgeText }, String(updates)),
				)
			: null,
	)
}

/** The header button: the pill, inside an error boundary so a render error cannot take the page. */
function HeaderPill() {
	const Guard = boundaryClass()
	return Guard ? createElement(Guard, null, createElement(Pill)) : createElement(Pill)
}

/** The navigation object this page was given, or the app's own hook when it was not passed. */
function navigationOf(props: Any): Any {
	if (props?.navigation) return props.navigation
	try {
		return (ReactNavigationNative as Any)?.useNavigation?.()
	} catch {
		return undefined
	}
}

/**
 * Our page: the app's own Plugins list, with our check button in its header.
 *
 * The page is drawn with a match, which is what keeps the app's own header button out of the
 * slot we fill. Nothing of the app's entry is touched: this is a page of ours.
 */
export default function PluginsPageScreen(props: Any) {
	const navigation = navigationOf(props)
	const installed = useRef(false)

	useLayoutEffect(() => {
		if (!navigation || typeof navigation.setOptions !== 'function') {
			log('page: this page has no navigation object, so no button is put in its header')
			return
		}
		if (installed.current) return
		installed.current = true
		try {
			navigation.setOptions({ headerRight: () => createElement(HeaderPill) })
			log('page: the check button is going into this page header')
		} catch (error) {
			noteError('page: putting the button in the header', error)
		}
	}, [navigation])

	const Page = pluginsPage()
	if (!Page) {
		log('page: this build has no pluginSettings.PluginsPage, so the page draws nothing')
		return null
	}
	try {
		return createElement(Page as Any, { match: () => true })
	} catch (error) {
		noteError('page: drawing the app plugins page', error)
		return null
	}
}
