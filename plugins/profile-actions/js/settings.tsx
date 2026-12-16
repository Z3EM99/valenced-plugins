/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text as RNText,
	View,
} from 'react-native'
import { copyLog } from './log'
import { bind, update, useSettings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const BG = '#000000'
const CARD = '#1a1b1e'
const DIVIDER = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const BLUE = '#5865f2'

interface Row {
	id: keyof Settings
	label: string
	hint: string
	icon: string
}

const ROWS: Row[] = [
	{
		id: 'picture',
		label: 'Save Profile Picture',
		hint: 'Saves the full size picture to your gallery.',
		icon: 'ImageIcon',
	},
	{
		id: 'banner',
		label: 'Save Profile Banner',
		hint: 'Saves the full size banner to your gallery.',
		icon: 'ImageIcon',
	},
	{
		id: 'bannerColor',
		label: 'Copy Banner Color',
		hint: 'Copies the banner colour as a hex code.',
		icon: 'PaintbrushIcon',
	},
	{
		id: 'primaryTheme',
		label: 'Copy Primary Profile Theme',
		hint: 'Copies the first profile theme colour.',
		icon: 'PaintbrushIcon',
	},
	{
		id: 'accentTheme',
		label: 'Copy Accent Profile Theme',
		hint: 'Copies the second profile theme colour.',
		icon: 'PaintbrushIcon',
	},
]

function icon(name: string): any {
	try {
		return lookupGeneratedIconComponent(name as never)
	} catch {
		return undefined
	}
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()

	return (
		<View style={styles.page}>
			<ScrollView contentContainerStyle={styles.content}>
				<RNText style={styles.section}>Profile menu</RNText>
				<View style={styles.card}>
					{ROWS.map((row, position) => {
						const Icon = icon(row.icon)
						return (
							<View
								key={row.id}
								style={[styles.row, position > 0 && styles.rowDivided]}
							>
								{Icon ? (
									<View style={styles.iconSlot}>
										<Icon size="sm" />
									</View>
								) : null}
								<View style={styles.rowText}>
									<RNText style={styles.label}>{row.label}</RNText>
									<RNText style={styles.hint}>{row.hint}</RNText>
								</View>
								<Switch
									value={settings[row.id] !== false}
									onValueChange={(value: boolean) =>
										update({ [row.id]: value } as Partial<Settings>)
									}
									trackColor={{ false: '#3f4147', true: BLUE }}
									thumbColor="#ffffff"
								/>
							</View>
						)
					})}
				</View>

				<RNText style={styles.note}>
					A switch off hides that row from the menu on every profile.
				</RNText>

				<Pressable
					onPress={copyLog}
					style={styles.logRow}
					accessibilityRole="button"
					accessibilityLabel="Copy log"
				>
					<RNText style={styles.logText}>Copy log</RNText>
				</Pressable>
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: BG },
	content: { paddingBottom: 60, paddingTop: 10 },
	section: {
		color: MUTED,
		fontSize: 13,
		marginBottom: 8,
		paddingHorizontal: 22,
	},
	card: {
		backgroundColor: CARD,
		borderRadius: 20,
		marginHorizontal: 14,
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 14,
		paddingHorizontal: 16,
	},
	rowDivided: { borderTopWidth: 1, borderTopColor: DIVIDER },
	iconSlot: { marginEnd: 12 },
	rowText: { flex: 1, marginEnd: 10 },
	label: { color: TEXT, fontSize: 16 },
	hint: { color: MUTED, fontSize: 12, marginTop: 3 },
	note: {
		color: MUTED,
		fontSize: 13,
		marginTop: 12,
		paddingHorizontal: 24,
	},
	logRow: {
		alignItems: 'center',
		marginTop: 28,
		paddingVertical: 14,
		marginHorizontal: 14,
		borderRadius: 16,
		backgroundColor: '#141518',
	},
	logText: { color: MUTED, fontSize: 15, fontWeight: '600' },
})
