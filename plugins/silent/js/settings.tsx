/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { RowIcon } from './icons'
import { copyLog } from './log'
import { FEATURE_ROWS, QUICK_ROW } from './rows'
import { bind, update, useSettings } from './store'
import { palette } from './theme'
import { SideChoice, Toggle } from './toggle'
import type { PluginApi } from '@valenced/plugins/types'
import type { FeatureRow } from './rows'
import type { Settings } from './store'

/**
 * The plugin's own page, drawn in the colours he approved: Onyx, with no theme
 * picker anywhere.
 */

function versionText(
	version: { nums?: number[]; label?: string } | undefined,
): string {
	const nums = Array.isArray(version?.nums) ? version.nums : []
	const base = nums.length > 0 ? nums.join('.') : '1.0.10'
	return version?.label ? `${base} ${version.label}` : base
}

function Card({
	row,
	value,
	onChange,
}: {
	row: FeatureRow
	value: boolean
	onChange: (value: boolean) => void
}) {
	return (
		<View style={styles.card}>
			<View style={styles.cardTop}>
				<View style={styles.icon}>
					<RowIcon names={row.icons} />
				</View>
				<Text style={styles.title}>{row.title}</Text>
				<Toggle value={value} onChange={onChange} label={row.title} />
			</View>
			<Text style={styles.description}>{row.description}</Text>
		</View>
	)
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()
	const version = versionText(
		(api?.plugin?.manifest?.version ?? undefined) as
			| { nums?: number[]; label?: string }
			| undefined,
	)

	return (
		<ScrollView style={styles.page} contentContainerStyle={styles.body}>
			<Text style={styles.byline}>BY Z3EM_EGY</Text>

			{FEATURE_ROWS.map(row => (
				<Card
					key={row.key}
					row={row}
					value={Boolean(settings[row.key])}
					onChange={value => update({ [row.key]: value } as Partial<Settings>)}
				/>
			))}

			<Text style={styles.sectionLabel}>Chat bar</Text>
			<Card
				row={QUICK_ROW}
				value={Boolean(settings[QUICK_ROW.key])}
				onChange={value =>
					update({ [QUICK_ROW.key]: value } as Partial<Settings>)
				}
			/>

			<View style={styles.card}>
				<View style={styles.cardTop}>
					<View style={styles.icon}>
						<RowIcon
							names={['ArrowsLeftRightIcon', 'SwitchIcon', 'SettingsIcon']}
						/>
					</View>
					<Text style={styles.title}>Button side</Text>
				</View>
				<Text style={styles.description}>
					Which end of the chat bar the Silent button sits on.
				</Text>
				<View style={styles.sideRow}>
					<SideChoice
						value={settings.side}
						onChange={side => update({ side })}
					/>
				</View>
			</View>

			<View style={styles.logRow}>
				<Pressable
					onPress={copyLog}
					style={({ pressed }) => [styles.logButton, pressed && styles.pressed]}
					accessibilityRole="button"
					accessibilityLabel="Copy log"
				>
					<Text style={styles.logText}>Copy log</Text>
				</Pressable>
				<Text style={styles.logHint}>Paste it to me when something breaks</Text>
			</View>

			<Text style={styles.footer}>{`SILENT · ${version}`}</Text>
		</ScrollView>
	)
}

const styles = StyleSheet.create({
	page: {
		flex: 1,
		backgroundColor: palette.bg,
		marginHorizontal: -16,
		marginTop: -8,
		marginBottom: -16,
	},
	body: { padding: 17, paddingBottom: 40 },
	byline: {
		color: palette.muted,
		fontSize: 11,
		fontWeight: '600',
		letterSpacing: 1.6,
		marginBottom: 14,
	},
	card: {
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 16,
		paddingHorizontal: 14,
		paddingVertical: 12,
		marginBottom: 12,
	},
	cardTop: { flexDirection: 'row', alignItems: 'center' },
	icon: { width: 26, alignItems: 'flex-start', justifyContent: 'center' },
	title: {
		flex: 1,
		color: palette.text,
		fontSize: 18,
		fontWeight: '700',
		paddingRight: 10,
	},
	description: {
		color: palette.body,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 4,
		paddingLeft: 26,
	},
	sideRow: { flexDirection: 'row', marginTop: 10, paddingLeft: 26 },
	sectionLabel: {
		color: palette.muted,
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 1.4,
		textTransform: 'uppercase',
		marginTop: 10,
		marginBottom: 10,
	},
	logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
	logButton: {
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 7,
	},
	logText: { color: palette.body, fontSize: 12, fontWeight: '600' },
	logHint: { color: palette.dim, fontSize: 11, flexShrink: 1 },
	pressed: { opacity: 0.7 },
	footer: {
		color: palette.dim,
		fontSize: 11,
		fontWeight: '600',
		letterSpacing: 2,
		textAlign: 'center',
		marginTop: 26,
	},
})
