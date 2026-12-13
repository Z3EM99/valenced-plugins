import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import SettingsScreen from './settings'
import EditScreen, { EditBoundary } from './edit'
import { lockedLabels } from './layout'
import { lastSeen, resolveTitle } from './patch'
import { liveSettings, subscribe } from './state'
import { paletteFor } from './theme'
import { flushWrites, readSettings, writeSettings } from './write'

/**
 * A row inside Discord's own Settings, in the Valenced section, that opens this
 * plugin's editor. Valenced registers settings rows through its own API, so no
 * component is patched: the row is a data entry, and the editor is our screen.
 */

const ROUTE = 'Settings Layout'
const ITEM = 'SettingsLayout'
const SECTION = 'VALENCED'
const ANCHOR = 'ValencedThemes'

type EditorActions = { save: () => void; back: () => void; isDirty: () => boolean }

function EditorRoute(props: {
	navigation?: {
		goBack?: () => void
		setOptions?: (options: Record<string, unknown>) => void
		addListener?: (
			event: string,
			callback: (event: { preventDefault?: () => void }) => void,
		) => (() => void) | undefined
	}
}) {
	const settings = liveSettings(readSettings)
	const palette = paletteFor(settings.theme)
	const [note, setNote] = useState('')
	// The row is here to edit the layout, so it opens the editor. The plugin's
	// own page stays one tap away, on the gear in the header.
	const [mode, setMode] = useState<'main' | 'edit'>('edit')
	const [, bump] = useState(0)

	useEffect(() => subscribe(() => bump(value => value + 1)), [])
	const [headerReady, setHeaderReady] = useState(0)
	const actions = useRef<EditorActions | null>(null)
	const sections = lastSeen.raw.length > 0 ? lastSeen.raw : lastSeen.sections
	const locked = lockedLabels(lastSeen.sections)

	const save = (next: typeof settings) => {
		writeSettings(next)
		bump(value => value + 1)
	}

	// Save and the gear live in the screen's own header, next to the title.
	useLayoutEffect(() => {
		const icon = { color: palette.text, fontSize: 26, lineHeight: 30 }

		if (mode !== 'edit') {
			// The main page: back leaves the plugin, and no extra actions.
			props.navigation?.setOptions?.({
				headerLeft: () => (
					<Pressable
						onPress={() => props.navigation?.goBack?.()}
						hitSlop={12}
						style={{ paddingHorizontal: 12, paddingVertical: 8 }}
					>
						<Text style={icon}>‹</Text>
					</Pressable>
				),
				headerRight: () => null,
			})
			return
		}

		props.navigation?.setOptions?.({
			headerLeft: () => (
				<Pressable
					onPress={() =>
						actions.current
							? actions.current.back()
							: props.navigation?.goBack?.()
					}
					hitSlop={12}
					style={{ paddingHorizontal: 12, paddingVertical: 8 }}
				>
					<Text style={icon}>‹</Text>
				</Pressable>
			),
			headerRight: () => (
				<View
					style={{
						flexDirection: 'row',
						alignItems: 'center',
						marginRight: 4,
					}}
				>
					<Pressable
						onPress={() => actions.current?.save()}
						hitSlop={10}
						style={{ paddingHorizontal: 10, paddingVertical: 8 }}
					>
						<Text
							style={{ color: palette.blue, fontSize: 15, fontWeight: '700' }}
						>
							Save
						</Text>
					</Pressable>
					<Pressable
						onPress={() => setMode('main')}
						hitSlop={10}
						style={{
							width: 40,
							height: 40,
							alignItems: 'center',
							justifyContent: 'center',
						}}
					>
						<TableRowAssetIcon name="SettingsIcon" />
					</Pressable>
				</View>
			),
		})
	}, [mode, palette.text, palette.blue, headerReady])

	// Leaving by the header arrow, the hardware back key or a swipe all land here.
	useEffect(() => {
		const unsubscribe = props.navigation?.addListener?.(
			'beforeRemove',
			event => {
				if (!actions.current?.isDirty()) return
				event.preventDefault?.()
				actions.current?.back()
			},
		)
		return unsubscribe
	}, [])

	// Tapping the row always lands on the plugin's own page. The editor is a
	// separate step from there, never the first thing that opens.
	if (mode !== 'edit') {
		return <SettingsScreen onEditLayout={() => setMode('edit')} />
	}

	return (
		<EditBoundary palette={paletteFor(settings.theme)}>
			<EditScreen
				hideBar
				onActions={next => {
					actions.current = next
					setHeaderReady(value => value + 1)
				}}
				onOpenSettings={() => setMode('main')}
				onBack={() => props.navigation?.goBack?.()}
				notice={note}
				sections={sections}
				titleOf={resolveTitle}
				theme={settings.theme}
				locked={label => locked.includes(label)}
				removedGroups={settings.hiddenGroups}
				removedRows={settings.hiddenRows}
				onRestoreBlocked={() => setNote('Restore the group first.')}
				onDone={(order, rows, hidden) => {
					// One write for the whole working copy: order, removals and
					// restores together, so nothing overwrites anything else.
					save({
						...settings,
						groups: order,
						rows: { ...settings.rows, ...rows },
						hiddenGroups: hidden.groups,
						hiddenRows: hidden.rows,
						editMode: false,
					})
					void flushWrites()
					setNote('Saved')
					setTimeout(() => {
						try {
							props.navigation?.goBack?.()
						} catch {}
					}, 400)
				}}
				onDeleteGroup={label =>
					save({
						...settings,
						hiddenGroups: [
							...settings.hiddenGroups.filter(item => item !== label),
							label,
						],
					})
				}
				onDeleteRow={(label, id) =>
					save({
						...settings,
						hiddenRows: [
							...settings.hiddenRows.filter(
								row => !(row.group === label && row.id === id),
							),
							{ group: label, id },
						],
					})
				}
				onRestoreGroup={label =>
					save({
						...settings,
						hiddenGroups: settings.hiddenGroups.filter(item => item !== label),
						shownRows: settings.shownRows.filter(row => row.group !== label),
					})
				}
				onRestoreRow={(label, id) => {
					const removed = settings.hiddenRows.some(
						row => row.group === label && row.id === id,
					)

					if (removed) {
						save({
							...settings,
							hiddenRows: settings.hiddenRows.filter(
								row => !(row.group === label && row.id === id),
							),
						})
						return
					}

					save({
						...settings,
						shownRows: [
							...settings.shownRows.filter(
								row => !(row.group === label && row.id === id),
							),
							{ group: label, id },
						],
					})
				}}
			/>
		</EditBoundary>
	)
}

/** What the Copy log says about the row. */
export const rowStatus = {
	state: 'not tried',
	section: 'none',
	/** What the section held when the row was placed, for the Copy log. */
	detail: '',
}

/** Adds the row to Discord's Settings. Returns its undo. */
export function installSettingsRow(): () => void {
	let undo: () => void = () => {}

	// The settings modules have to be loaded before a row can be added, which is
	// how Valenced's own Plugins Tree row does it.
	const stop = onSettingsModulesLoaded(() => {
		undo = register()
	})

	rowStatus.state = 'registered'

	return () => {
		stop()
		undo()
	}
}

/**
 * Puts the row in the Valenced section, above Themes when that row is there.
 * Themes places itself as it loads, which can be after us, so the position is
 * reapplied for a few seconds, and the list is asked to rebuild each time.
 */
function register(): () => void {
	const item = {
		parent: null,
		type: 'route' as const,
		IconComponent: () => <TableRowAssetIcon name="SettingsIcon" />,
		useTitle: () => 'Settings Layout',
		screen: { route: ROUTE, getComponent: () => EditorRoute },
	}

	const unregister = registerSettingsItems({ [ITEM]: item } as never)

	let remove: (() => void) | undefined
	let placed = false

	const place = () => {
		try {
			remove?.()
			remove = addSettingsItemToSection(SECTION, items => {
				rowStatus.detail = items.slice(0, 8).join(', ')
				if (items.includes(ANCHOR)) placed = true
				if (items.includes(ITEM)) return items
				const at = items.indexOf(ANCHOR)
				const next = [...items]
				next.splice(at < 0 ? next.length : at, 0, ITEM)
				return next
			})
			rowStatus.section = SECTION
		} catch (error) {
			rowStatus.section = `failed: ${String(error).slice(0, 60)}`
		}

		try {
			refreshSettings()
		} catch {}
	}

	place()

	let tries = 0
	const timer = setInterval(() => {
		if (placed || ++tries > 20) clearInterval(timer)
		else place()
	}, 500)

	return () => {
		clearInterval(timer)
		remove?.()
		unregister()
		try {
			refreshSettings()
		} catch {}
	}
}
