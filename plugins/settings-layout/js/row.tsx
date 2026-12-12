import {
	addSettingsItemToSection,
	refreshSettings,
	registerSettingsItem,
} from '@valenced/discord/modules/settings'
import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import EditScreen, { EditBoundary } from './edit'
import { lockedLabels } from './layout'
import { lastSeen, resolveTitle } from './patch'
import { paletteFor } from './theme'
import { readSettings, writeSettings } from './write'

/**
 * A row inside Discord's own Settings, in the Valenced section, that opens this
 * plugin's editor. Valenced registers settings rows through its own API, so no
 * component is patched: the row is a data entry, and the editor is our screen.
 */

const ROUTE = 'SETTINGS_LAYOUT_EDITOR'
const ITEM = 'SETTINGS_LAYOUT_EDIT_ROW'

interface Section {
	label?: string
	settings: string[]
}

/**
 * Valenced keeps the Settings sections it registers in its own module. Its
 * types do not declare that module, so it is read from the runtime object
 * rather than imported.
 */
function sections(): Record<string, Section> | null {
	const runtime = (globalThis as { valenced?: any }).valenced
	return runtime?.discord?.modules?.settings?._internal?.sSections ?? null
}

/** The section Valenced's own rows are listed in. */
function valencedSection(): string | null {
	const all = sections()
	if (!all) return null

	for (const key of Object.keys(all)) {
		const settings = all[key]?.settings ?? []
		if (settings.includes('ValencedPlugins') || settings.includes('Valenced')) {
			return key
		}
	}

	return null
}

function EditorRoute() {
	const settings = readSettings()
	const [note, setNote] = useState('')
	const [, bump] = useState(0)
	const sections = lastSeen.raw.length > 0 ? lastSeen.raw : lastSeen.sections
	const locked = lockedLabels(lastSeen.sections)

	const save = (next: typeof settings) => {
		writeSettings(next)
		bump(value => value + 1)
	}

	return (
		<EditBoundary palette={paletteFor(settings.theme)}>
			{note ? (
				<Pressable onPress={() => setNote('')} style={{ padding: 10 }}>
					<Text style={{ color: paletteFor(settings.theme).text, fontSize: 13 }}>
						{note}
					</Text>
				</Pressable>
			) : null}
			<EditScreen
				sections={sections}
				titleOf={resolveTitle}
				theme={settings.theme}
				locked={label => locked.includes(label)}
				removedGroups={settings.hiddenGroups}
				removedRows={settings.hiddenRows.map(row => row.id)}
				onRestoreBlocked={() => setNote('Restore the group first.')}
				onDone={(order, rows) =>
					save({
						...settings,
						groups: order,
						rows: { ...settings.rows, ...rows },
						editMode: false,
					})
				}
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
export const rowStatus = { state: 'not tried', section: 'none' }

/** Adds the row to Discord's Settings. Returns its undo. */
export function installSettingsRow(): () => void {
	try {
		// Top level, so it draws as a row of its own rather than inside the
		// Valenced screen; then it is added to the section Valenced's own rows
		// live in, which is the list he is looking at.
		const undoItem = registerSettingsItem(ITEM, {
			type: 'route',
			parent: null,
			useTitle: () => 'Settings Layout',
			screen: {
				route: ROUTE,
				getComponent: () => EditorRoute,
			},
		} as never)

		let undoSection: (() => void) | null = null
		let tries = 0

		// Valenced registers its sections during its own start, which may be a
		// moment after ours, so keep trying for a few seconds.
		const attach = () => {
			const key = valencedSection()
			if (!key) {
				if (tries < 10) {
					tries += 1
					setTimeout(attach, 1500)
				}
				return
			}

			try {
				undoSection = addSettingsItemToSection(key, ITEM, 0)
				rowStatus.section = key
				try {
					refreshSettings()
				} catch {}
			} catch (error) {
				rowStatus.section = `failed: ${String(error).slice(0, 60)}`
			}
		}

		attach()

		rowStatus.state = 'registered'

		// The list is drawn once and cached, so ask for a rebuild now that the
		// row exists.
		try {
			refreshSettings()
		} catch {}

		return () => {
			try {
				undoSection?.()
			} catch {}
			undoItem()
		}
	} catch (error) {
		rowStatus.state = `failed: ${String(error).slice(0, 120)}`
		return () => {}
	}
}
