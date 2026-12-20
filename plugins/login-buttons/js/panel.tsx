import { AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { RootNavigationRef } from '@valenced/discord/modules/main_tabs_v2'
import { React, ReactNative } from '@valenced/react'
import {
	type PluginRow,
	readPlugins,
	setPluginEnabled,
	uninstallPlugin,
} from './bridge'
import { ICONS } from './icons'
import { log, noteError, toast } from './log'

const { AlertModal, AlertActionButton, Text } = Design
const { View, Pressable, Modal, ScrollView, TextInput, Image } = ReactNative

const Colours = {
	screen: '#313338',
	card: '#2b2d31',
	divider: '#3f4147',
	tile: '#3f4147',
	input: '#1e1f22',
	title: '#f2f3f5',
	muted: '#b5bac1',
	faint: '#87898c',
	blurple: '#5865f2',
	off: '#4e5058',
	danger: '#f23f43',
}

const S = {
	screen: { flex: 1, backgroundColor: Colours.screen },
	header: {
		height: 56,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
	},
	headerTitle: { color: Colours.title, fontSize: 18, fontWeight: '700' },
	done: { color: Colours.blurple, fontSize: 15, fontWeight: '600' },
	search: {
		height: 36,
		borderRadius: 18,
		backgroundColor: Colours.input,
		marginHorizontal: 16,
		paddingHorizontal: 12,
		flexDirection: 'row',
		alignItems: 'center',
	},
	searchGlyph: { width: 17, height: 17, marginRight: 8, opacity: 0.8 },
	searchInput: { flex: 1, color: Colours.title, fontSize: 14, padding: 0 },
	meta: {
		color: Colours.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.4,
		marginTop: 14,
		marginBottom: 8,
		marginHorizontal: 20,
	},
	card: {
		backgroundColor: Colours.card,
		borderRadius: 12,
		marginHorizontal: 16,
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 11,
		paddingHorizontal: 14,
		borderBottomWidth: 1,
		borderBottomColor: Colours.divider,
	},
	rowLast: { borderBottomWidth: 0 },
	tile: {
		width: 36,
		height: 36,
		borderRadius: 10,
		backgroundColor: Colours.tile,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	glyph: { width: 20, height: 20 },
	texts: { flex: 1, minWidth: 0 },
	name: { color: Colours.title, fontSize: 15, fontWeight: '500' },
	sub: { color: Colours.muted, fontSize: 12, marginTop: 2 },
	track: {
		width: 40,
		height: 24,
		borderRadius: 12,
		justifyContent: 'center',
		marginLeft: 10,
	},
	knob: {
		width: 18,
		height: 18,
		borderRadius: 9,
		backgroundColor: '#ffffff',
	},
	actionBtn: {
		width: 30,
		height: 30,
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 6,
	},
	empty: { color: Colours.muted, fontSize: 14, textAlign: 'center', marginTop: 24 },
	footNote: {
		color: Colours.faint,
		fontSize: 12,
		lineHeight: 17,
		marginHorizontal: 20,
		marginTop: 14,
	},
}

function subtitleOf(row: PluginRow): string {
	const bits: string[] = []
	if (row.version) bits.push(`v${row.version}`)
	if (row.essential) bits.push('Built-in')
	else if (row.internal) bits.push('Valenced')
	else if (row.author) bits.push(row.author)
	return bits.join(' · ')
}

function openSettings(id: string): void {
	try {
		const navigation = (RootNavigationRef as any).getRootNavigationRef()
		if (!navigation?.isReady?.()) {
			toast('Open this plugin from Valenced settings after you sign in')
			return
		}
		navigation.navigate(id)
	} catch (error) {
		noteError('openSettings', error)
		toast('Its settings open from Valenced settings after you sign in')
	}
}

function confirmUninstall(row: PluginRow, onDone: () => void): void {
	AlertActionCreators.openAlert(
		'com.z3em99.login-buttons.uninstall',
		(
			<AlertModal
				title={`Remove ${row.name}?`}
				content={
					<Text color="text-default">
						{row.name} and its saved data will be removed. This cannot be undone.
					</Text>
				}
				actions={
					<>
						<AlertActionButton
							onPress={() => onDone()}
							text="Remove"
							variant="destructive"
						/>
						<AlertActionButton text="Cancel" variant="secondary" />
					</>
				}
			/>
		) as any,
	)
}

function PluginRowView({
	row,
	last,
	busy,
	onToggle,
	onRemove,
}: {
	row: PluginRow
	last: boolean
	busy: boolean
	onToggle: () => void
	onRemove: () => void
}) {
	// Valenced lets a built-in plugin be switched off unless it is essential, and
	// never lets one be uninstalled.
	const canToggle = !row.essential
	const canRemove = !row.internal && !row.essential
	return (
		<View style={last ? { ...S.row, ...S.rowLast } : S.row}>
			<View style={S.tile}>
				<Image source={{ uri: ICONS.puzzle }} style={S.glyph} />
			</View>
			<View style={S.texts}>
				<Text style={S.name} numberOfLines={1}>
					{row.name}
				</Text>
				<Text style={S.sub} numberOfLines={1}>
					{subtitleOf(row)}
				</Text>
			</View>
			<Pressable
				onPress={!canToggle || busy ? undefined : onToggle}
				style={[
					S.track,
					{ backgroundColor: row.enabled ? Colours.blurple : Colours.off },
					!canToggle ? { opacity: 0.5 } : null,
				]}
			>
				<View
					style={[
						S.knob,
						{
							marginLeft: row.enabled ? 19 : 3,
							backgroundColor: row.enabled ? '#ffffff' : '#b5bac1',
						},
					]}
				/>
			</Pressable>
			<Pressable onPress={() => openSettings(row.id)} style={S.actionBtn}>
				<Image source={{ uri: ICONS.sliders }} style={S.glyph} />
			</Pressable>
			{!canRemove ? (
				<View style={S.actionBtn}>
					<Image source={{ uri: ICONS.lock }} style={S.glyph} />
				</View>
			) : (
				<Pressable
					onPress={busy ? undefined : onRemove}
					style={S.actionBtn}
				>
					<Image source={{ uri: ICONS.trash }} style={S.glyph} />
				</Pressable>
			)}
		</View>
	)
}

export function PluginsPanel({
	visible,
	onClose,
}: {
	visible: boolean
	onClose: () => void
}) {
	const [rows, setRows] = React.useState<PluginRow[] | null>(null)
	const [query, setQuery] = React.useState('')
	const [busy, setBusy] = React.useState<string | null>(null)

	const refresh = React.useCallback(() => {
		try {
			setRows(readPlugins())
		} catch (error) {
			noteError('readPlugins', error)
			setRows([])
			toast('The plugin list could not be read')
		}
	}, [])

	React.useEffect(() => {
		if (visible) {
			refresh()
			log('plugin list opened')
		}
	}, [visible, refresh])

	async function toggle(row: PluginRow) {
		setBusy(row.id)
		try {
			await setPluginEnabled(row.id, !row.enabled)
			log(`${row.enabled ? 'disabled' : 'enabled'} ${row.id}`)
			refresh()
			toast(
				row.enabled
					? `${row.name} disabled`
					: `${row.name} enabled, restart Discord to start it`,
			)
		} catch (error) {
			noteError('setEnabled', error)
			toast(`${row.name} could not be changed`)
		} finally {
			setBusy(null)
		}
	}

	async function remove(row: PluginRow) {
		setBusy(row.id)
		try {
			await uninstallPlugin(row.id)
			log(`removed ${row.id}`)
			refresh()
			toast(`${row.name} removed`)
		} catch (error) {
			noteError('uninstall', error)
			toast(`${row.name} could not be removed`)
		} finally {
			setBusy(null)
		}
	}

	const all = rows ?? []
	const needle = query.trim().toLowerCase()
	const shown = needle
		? all.filter(
				row =>
					row.name.toLowerCase().includes(needle) ||
					row.id.toLowerCase().includes(needle),
			)
		: all
	const enabledCount = all.filter(row => row.enabled).length

	return (
		<Modal
			visible={visible}
			animationType="slide"
			onRequestClose={onClose}
			statusBarTranslucent
		>
			<View style={S.screen}>
				<View style={S.header}>
					<Text style={S.headerTitle}>Plugins</Text>
					<Pressable onPress={onClose} hitSlop={12}>
						<Text style={S.done}>Done</Text>
					</Pressable>
				</View>

				<View style={S.search}>
					<Image source={{ uri: ICONS.search }} style={S.searchGlyph} />
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search plugins"
						placeholderTextColor={Colours.faint}
						style={S.searchInput}
						autoCorrect={false}
					/>
				</View>

				<Text style={S.meta}>
					{`${all.length} installed · ${enabledCount} enabled`}
				</Text>

				<ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
					{shown.length === 0 ? (
						<Text style={S.empty}>
							{rows === null ? 'Reading the plugin list' : 'No plugins match'}
						</Text>
					) : (
						<View style={S.card}>
							{shown.map((row, index) => (
								<PluginRowView
									key={row.id}
									row={row}
									last={index === shown.length - 1}
									busy={busy === row.id}
									onToggle={() => toggle(row)}
									onRemove={() => confirmUninstall(row, () => remove(row))}
								/>
							))}
						</View>
					)}

					<Text style={S.footNote}>
						The switch turns a plugin on or off. A plugin turned on here
						starts the next time Discord starts. The sliders open its
						settings, and the bin removes it along with its saved data.
					</Text>
				</ScrollView>
			</View>
		</Modal>
	)
}
