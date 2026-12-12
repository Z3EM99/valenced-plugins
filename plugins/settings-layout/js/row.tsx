import { registerSettingsItem } from '@valenced/discord/modules/settings'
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
export const rowStatus = { state: 'not tried' }

/** Adds the row to Discord's Settings. Returns its undo. */
export function installSettingsRow(): () => void {
	try {
		const undo = registerSettingsItem(ITEM, {
			type: 'route',
			parent: 'Valenced',
			useTitle: () => 'Settings Layout',
			screen: {
				route: ROUTE,
				getComponent: () => EditorRoute,
			},
		} as never)

		rowStatus.state = 'registered'
		return undo
	} catch (error) {
		rowStatus.state = `failed: ${String(error).slice(0, 120)}`
		return () => {}
	}
}
