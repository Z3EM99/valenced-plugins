/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * One row at the very top of the Settings page: "Check for updates".
 *
 * How it is placed, read off the client (bundle/src/plugins/start/settings/index.ts:184-187):
 * the Settings page is a list of sections, and a section whose index is 0 - or absent - is
 * unshifted above every section Discord itself adds. So this registers a section of its own with
 * index 0, holding one item. The item is a pressable with a screen: pressable so the row calls
 * onPress, and a screen as well so any path that builds a navigator screen for a top-level item
 * finds one.
 */
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import {
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
	registerSettingsSection,
} from '@valenced/discord/modules/settings'
import { createElement } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { check, count } from './flow'
import { iconName } from './icons'
import { usable } from './live'
import { log, noteError } from './log'
import SettingsComponent from './settings'

type Any = Record<string, any>

/** Our own key. The app's own entries are never written to. */
export const KEY = 'com.z3em99.plugin-manager.check'
/** The section that holds it. Ours, so nothing of the app's is touched. */
const SECTION = 'com.z3em99.plugin-manager'
/** The label above the row. */
const LABEL = 'Plugin Manager'
/** What the row says. */
const TITLE = 'Check for updates'
/** The route of the screen behind the row, for any path that builds one. */
const ROUTE = 'com.z3em99.plugin-manager.check-screen'
/** 0 is unshifted above everything, per the client's overview patch. */
const INDEX = 0

/** Set when the plugin stops, so a late settings load cannot add anything after that. */
let stopped = false
/** Everything the registration did, undone in reverse. */
let undo: Array<() => void> = []

/** The chip's styles. Built on first use, never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = StyleSheet.create({
				// Glass, small: a translucent chip with a hairline edge, drawn in the row's
				// trailing slot. The row itself is the app's, so only this part is ours.
				chip: {
					minWidth: 22,
					height: 20,
					paddingHorizontal: 6,
					borderRadius: 10,
					alignItems: 'center',
					justifyContent: 'center',
					backgroundColor: 'rgba(255, 255, 255, 0.14)',
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: 'rgba(255, 255, 255, 0.28)',
				},
				chipText: {
					color: '#ffffff',
					fontSize: 12,
					fontWeight: '700',
				},
			})
		} catch {
			styles = {}
		}
	}
	return styles
}

/** The count, in a glass chip. Nothing at all when there is nothing waiting. */
function CountChip() {
	const waiting = count()
	if (!waiting || waiting < 1) return null
	const styles = getStyles()
	const Text_ = usable((Design as Any)?.Text)
	return createElement(
		View,
		{ style: styles.chip },
		Text_
			? createElement(Text_, { variant: 'body-xs/semibold', color: 'text-strong' } as Any, String(waiting))
			: createElement(Text, { style: styles.chipText }, String(waiting)),
	)
}

/** The row's icon, read while it is drawn, never while the script loads. */
function RowIcon() {
	const Icon = usable(TableRowAssetIcon)
	const name = iconName(['RetryIcon', 'RefreshIcon', 'CircleCheckIcon'])
	if (!Icon || !name) return null
	return createElement(Icon as Any, { name })
}

/** Runs the check the page runs, then asks for the list to be rebuilt so the chip is current. */
function runCheck(): void {
	log('row: pressed, checking for updates')
	void check(true).finally(() => {
		try {
			refreshSettings()
		} catch (error) {
			noteError('row: refreshing the settings after a check', error)
		}
	})
}

/** Takes the row and the section back out of Settings. */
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
		log('row: the row and its section are out of Settings and the list is rebuilt')
	} catch (error) {
		noteError('row: refreshing the settings after the restore', error)
	}
}

/** Puts our section at the top of the Settings page, with the one row in it. */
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

		try {
			const unregister = registerSettingsItems({
				[KEY]: {
					// A pressable row: that is the type whose row calls onPress.
					type: 'pressable',
					withArrow: false,
					// Top level, and with a screen of its own, so any path that builds a
					// navigator screen for a top-level item finds one instead of nothing.
					parent: null,
					IconComponent: RowIcon,
					useTitle: () => TITLE,
					useTrailing: () => createElement(CountChip),
					onPress: runCheck,
					screen: {
						route: ROUTE,
						getComponent: () => SettingsComponent,
					},
				} as Any,
			})
			undo.push(() => unregister())
			log(`row: registered "${TITLE}" as type pressable (parent null, with a screen at ${ROUTE})`)

			let placed = false
			try {
				const unregisterSection = registerSettingsSection(SECTION, {
					label: LABEL,
					settings: [KEY],
					index: INDEX,
				} as Any)
				undo.push(() => unregisterSection())
				placed = true
			} catch (error) {
				noteError('row: registering the section', error)
			}

			refreshSettings()
			log(
				`row: section "${LABEL}" registered with index ${INDEX}${
					placed ? ', so the client unshifts it above every section Discord adds' : ', but it could not be registered'
				}`,
			)
			log('row: the app rebuilds the settings list itself, and its own entries were never touched')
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
