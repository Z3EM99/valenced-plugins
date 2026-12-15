/*
 * Part of Chat Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { useState } from 'react'
import { Pressable, ScrollView, Text as RNText, TextInput, View } from 'react-native'
import { hueHex } from './colour'
import { iconName } from './icons'
import { copyLog } from './log'
import {
	MAX_CYCLE,
	MIN_CYCLE,
	bind,
	update,
	useSettings,
} from './store'
import type { Chats, Mode, ApplyTo, Settings } from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { ReactNode } from 'react'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet. Every design component is therefore
 * resolved when the screen draws, not when the module is evaluated.
 */
const design = () => (valenced as any).discord.design.Design

const Page = (props: { children?: ReactNode }) => {
	const RealPage = (valenced as any).components.Page
	return <RealPage {...props} />
}

const Text = (props: any) => {
	const Real = design().Text
	return <Real {...props} />
}

const Slider = (props: any) => {
	const Real = design().Slider
	return <Real {...props} />
}

const TableRow = (props: any) => {
	const Real = design().TableRow
	return <Real {...props} />
}

const TableRowGroup = (props: any) => {
	const Real = design().TableRowGroup
	return <Real {...props} />
}

const TableRowAssetIcon = (props: any) => {
	const Real = (valenced as any).components.TableRowAssetIcon
	return <Real {...props} />
}

const SWATCHES: Array<[string, string]> = [
	['#F2F3F5', 'White'],
	['#57F287', 'Mint'],
	['#5DADEC', 'Sky'],
	['#A78BFA', 'Violet'],
	['#FF7EB6', 'Rose'],
	['#FEE75C', 'Amber'],
	['#F0A46B', 'Peach'],
]

const SWATCH = 40
const penIcon = iconName(['PaintbrushIcon', 'PencilIcon', 'PaintPaletteIcon'])

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	// A settings screen that throws takes the whole plugin row down with it.
	try {
		return <SettingsScreen api={api} />
	} catch (error) {
		return (
			<Page>
				<View style={styles.page}>
					<RNText style={styles.errorTitle}>Chat Text Color</RNText>
					<RNText style={styles.errorText}>
						The settings screen could not be drawn: {String(error)}
					</RNText>
				</View>
			</Page>
		)
	}
}

function SettingsScreen({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<Preview settings={settings} />

					<View style={styles.group}>
						<Text variant="text-xs/semibold" color="text-muted">
							STYLE
						</Text>
						<View style={styles.pills}>
							{(['solid', 'rainbow'] as Mode[]).map(mode => (
								<Pressable
									key={mode}
									onPress={() => update({ mode })}
									style={[styles.pill, settings.mode === mode && styles.pillOn]}
								>
									<Text
										variant="text-sm/semibold"
										color={settings.mode === mode ? 'text-default' : 'text-muted'}
									>
										{mode === 'solid' ? 'Solid' : 'Rainbow'}
									</Text>
								</Pressable>
							))}
						</View>
					</View>

					{settings.mode === 'solid' ? (
						<SolidColour settings={settings} />
					) : (
						<RainbowCycle settings={settings} />
					)}

					<Choice
						title="APPLY TO"
						options={[
							['all', 'All messages', 'Everyone in the chat'],
							['mine', 'Only my messages', 'The messages you send'],
						]}
						value={settings.applyTo}
						onPick={applyTo => update({ applyTo: applyTo as ApplyTo })}
					/>

					<Choice
						title="CHATS"
						options={[
							['all', 'Every chat', 'Servers, DMs and group DMs'],
							['servers', 'Servers only', 'DMs stay Discord\'s colour'],
							['dms', 'DMs only', 'Servers stay Discord\'s colour'],
						]}
						value={settings.chats}
						onPick={chats => update({ chats: chats as Chats })}
					/>

					<View style={styles.note}>
						<Text variant="text-sm/medium" color="text-muted">
							Discord draws a message in one colour, so the rainbow runs from
							message to message. If Speech Bubbles is on, it sets the text colour
							itself and this plugin will not show until its text colour is off.
						</Text>
					</View>

					<TableRowGroup>
						<TableRow
							icon={
								penIcon ? <TableRowAssetIcon name={penIcon} /> : undefined
							}
							label="Copy log"
							subLabel="Puts the plugin's recent lines on the clipboard"
							onPress={copyLog}
						/>
					</TableRowGroup>
				</View>
			</ScrollView>
		</Page>
	)
}

/** The colour a message would take, drawn in the plugin's own colours. */
function Preview({ settings }: { settings: Settings }) {
	const lines =
		settings.mode === 'solid'
			? [settings.colour]
			: [0, 1, 2].map(step =>
					hueHex((step * 360) / Math.max(1, settings.cycle)),
				)

	return (
		<View style={styles.preview}>
			<View style={styles.previewRow}>
				<View style={[styles.avatar, { backgroundColor: '#F47FFF' }]}>
					<RNText style={styles.avatarText}>A</RNText>
				</View>
				<View style={styles.previewBody}>
					<View style={styles.previewName}>
						<RNText style={[styles.name, { color: '#F47FFF' }]}>Ava</RNText>
						<RNText style={styles.time}>Today at 2:14 AM</RNText>
					</View>
					<RNText style={[styles.previewText, { color: lines[0] }]}>
						Good morning! Are we still on for tonight?
					</RNText>
					{lines.slice(1).map((colour, index) => (
						<RNText
							key={colour + index}
							style={[styles.previewText, { color: colour, marginTop: 6 }]}
						>
							{index === 0 ? 'Yes, nine works for me.' : "I'll book the table then."}
						</RNText>
					))}
				</View>
			</View>
		</View>
	)
}

function SolidColour({ settings }: { settings: Settings }) {
	const [draft, setDraft] = useState(settings.colour)

	return (
		<View style={styles.group}>
			<Text variant="text-xs/semibold" color="text-muted">
				COLOUR
			</Text>
			<View style={styles.swatchRow}>
				{SWATCHES.map(([hex, name]) => (
					<Pressable
						key={hex}
						accessibilityLabel={name}
						onPress={() => {
							setDraft(hex)
							update({ colour: hex })
						}}
						style={[
							styles.swatch,
							{ backgroundColor: hex },
							settings.colour === hex && styles.swatchOn,
						]}
					/>
				))}
			</View>
			<View style={styles.hexRow}>
				<Text variant="text-sm/medium" color="text-muted">
					Custom colour
				</Text>
				<TextInput
					value={draft}
					onChangeText={setDraft}
					onEndEditing={() => {
						if (/^#[0-9a-fA-F]{6}$/.test(draft)) {
							update({ colour: draft.toUpperCase() })
						} else {
							setDraft(settings.colour)
						}
					}}
					autoCapitalize="characters"
					autoCorrect={false}
					maxLength={7}
					placeholder="#RRGGBB"
					placeholderTextColor="#949ba4"
					style={styles.hexInput}
				/>
				<View style={[styles.hexChip, { backgroundColor: settings.colour }]} />
			</View>
		</View>
	)
}

function RainbowCycle({ settings }: { settings: Settings }) {
	return (
		<View style={styles.group}>
			<Text variant="text-xs/semibold" color="text-muted">
				RAINBOW
			</Text>
			<View style={styles.card}>
				<View style={styles.sliderHeader}>
					<Text variant="text-sm/semibold" color="text-default">
						Cycle
					</Text>
					<Text variant="text-sm/medium" color="text-muted">
						{String(settings.cycle)}
					</Text>
				</View>
				<Slider
					value={settings.cycle}
					step={1}
					minimumValue={MIN_CYCLE}
					maximumValue={MAX_CYCLE}
					minValue={MIN_CYCLE}
					maxValue={MAX_CYCLE}
					onValueChange={(cycle: number) => update({ cycle })}
					onChange={(cycle: number) => update({ cycle })}
					accessibilityLabel="Cycle"
				/>
			</View>
			<Text variant="text-sm/medium" color="text-muted">
				Every message takes the next colour, and the wheel starts again after this
				many messages.
			</Text>
		</View>
	)
}

function Choice({
	title,
	options,
	value,
	onPick,
}: {
	title: string
	options: Array<[string, string, string]>
	value: string
	onPick: (value: string) => void
}) {
	return (
		<View style={styles.group}>
			<Text variant="text-xs/semibold" color="text-muted">
				{title}
			</Text>
			<View style={styles.card}>
				{options.map(([key, label, sub]) => (
					<Pressable
						key={key}
						onPress={() => onPick(key)}
						style={styles.choiceRow}
					>
						<View style={styles.choiceText}>
							<Text variant="text-md/medium" color="text-default">
								{label}
							</Text>
							<Text variant="text-sm/medium" color="text-muted">
								{sub}
							</Text>
						</View>
						<View style={[styles.radio, value === key && styles.radioOn]}>
							{value === key ? <View style={styles.radioDot} /> : null}
						</View>
					</Pressable>
				))}
			</View>
		</View>
	)
}

const styles: Record<string, any> = {
	page: { gap: 20, paddingBottom: 24 },
	group: { gap: 8 },
	errorTitle: { color: '#f2f3f5', fontSize: 16, fontWeight: '700' },
	errorText: { color: '#949ba4', fontSize: 13, marginTop: 6 },
	preview: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
	},
	previewRow: { flexDirection: 'row', gap: 10 },
	previewBody: { flex: 1 },
	previewName: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
	avatar: {
		width: 38,
		height: 38,
		borderRadius: 19,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarText: { color: '#111111', fontWeight: '700', fontSize: 15 },
	name: { fontSize: 14.5, fontWeight: '700' },
	time: { fontSize: 11, color: '#949ba4' },
	previewText: { fontSize: 15, lineHeight: 21, marginTop: 2 },
	pills: { flexDirection: 'row', gap: 4 },
	pill: {
		flex: 1,
		paddingVertical: 10,
		borderRadius: 9,
		alignItems: 'center',
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
	},
	pillOn: { backgroundColor: 'rgba(255, 255, 255, 0.14)' },
	swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
	swatch: {
		width: SWATCH,
		height: SWATCH,
		borderRadius: SWATCH / 2,
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.12)',
	},
	swatchOn: { borderColor: 'rgba(255, 255, 255, 0.95)' },
	hexRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
	hexInput: {
		flex: 1,
		color: '#f2f3f5',
		backgroundColor: 'rgba(255, 255, 255, 0.06)',
		borderRadius: 10,
		paddingHorizontal: 10,
		paddingVertical: 8,
		fontSize: 14,
	},
	hexChip: { width: 34, height: 34, borderRadius: 9 },
	card: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
		gap: 10,
	},
	sliderHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	choiceRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingVertical: 10,
	},
	choiceText: { flex: 1, gap: 2 },
	radio: {
		width: 20,
		height: 20,
		borderRadius: 10,
		borderWidth: 2,
		borderColor: '#b5bac1',
		alignItems: 'center',
		justifyContent: 'center',
	},
	radioOn: { borderColor: '#5865f2' },
	radioDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
		backgroundColor: '#5865f2',
	},
	note: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
	},
}
