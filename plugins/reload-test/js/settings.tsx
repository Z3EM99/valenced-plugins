/*
 * Part of Reload Test, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The test plugin's own page. It asks for a reload when it opens, and has a row to ask again
 * and a row to copy the log.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useEffect } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { copyLog, log } from './log'
import { askReload } from './reload'
import { accent, update, useSettings } from './store'

const BOTTOM_ROOM = 72

/** The page's own styles, built on first use and never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (styles) return styles
	try {
		styles = StyleSheet.create({
			// The accent bar: the setting's effect, as it was read when the plugin started.
			accent: {
				borderRadius: 12,
				paddingVertical: 10,
				paddingHorizontal: 14,
				alignItems: 'center',
				justifyContent: 'center',
			},
		})
	} catch {
		styles = {}
	}
	return styles
}

function usable(value: any): any {
	try {
		const peek = value?.[Symbol.for('valenced.live')]
		const real = typeof peek === 'function' ? peek() : value
		if (typeof real === 'function' || typeof real === 'string') return value
		if (typeof real === 'object' && real !== null) return value
	} catch {
		// Not available.
	}
	return undefined
}

export default function SettingsComponent() {
	const current = useSettings()
	const design = (Design ?? {}) as Record<string, any>
	const TableSwitchRow = usable(design.TableSwitchRow)
	const PageView = usable(Page)
	const Icon = usable(TableRowAssetIcon)
	const Scroll = usable(ScrollView)
	const Stack = usable(design.Stack)
	const TableRow = usable(design.TableRow)
	const TableRowGroup = usable(design.TableRowGroup)

	// Asking here, a moment after the page is drawn, so the prompt is not inside the render.
	useEffect(() => {
		log('settings: the page opened')
		const timer = setTimeout(
			() => askReload('Reload required: the plugin settings page was opened'),
			400,
		)
		return () => clearTimeout(timer)
	}, [])

	if (!PageView || !Stack || !TableRow || !TableRowGroup) {
		log('settings: the app settings rows are not available, so the page draws nothing')
		return null
	}

	const icon = (name: string) => (Icon ? <Icon name={name} /> : undefined)

	const rows = (
		<Stack spacing={24}>
			{/* The accent as it was read when the plugin started: it does not move until a reload. */}
			<View style={[getStyles().accent, { backgroundColor: accent }]}>
				{design.Text
					? <design.Text variant="body-md/semibold" color="text-strong">
							{`Accent for this run: ${accent === '#3fbf7f' ? 'green' : 'amber'}`}
						</design.Text>
					: null}
			</View>

			{TableSwitchRow ? (
				<TableRowGroup>
					<TableSwitchRow
						icon={icon('PaintPaletteIcon') ?? icon('RetryIcon')}
						label="Green accent"
						subLabel="Draws this page in green. Applies after the reload."
						value={Boolean(current.greenAccent)}
						onValueChange={(value: boolean) => {
							update({ greenAccent: value })
							askReload(
								`Reload required: the "Green accent" setting was turned ${value ? 'on' : 'off'}`,
							)
						}}
					/>
				</TableRowGroup>
			) : null}

			<TableRowGroup title="Reload Test">
				<TableRow
					icon={icon('RetryIcon')}
					label="Ask for a reload again"
					subLabel="Shows the same prompt this page shows when it opens."
					onPress={() => askReload('Reload required: you asked for the prompt again')}
				/>
				<TableRow
					icon={icon('CopyIcon')}
					label="Copy log"
					subLabel="Puts what this plugin has done on the clipboard."
					onPress={copyLog}
				/>
			</TableRowGroup>
		</Stack>
	)

	return (
		<PageView>
			{Scroll ? (
				<Scroll contentContainerStyle={{ paddingBottom: BOTTOM_ROOM }}>{rows}</Scroll>
			) : (
				rows
			)}
		</PageView>
	)
}
