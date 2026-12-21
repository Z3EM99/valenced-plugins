import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { React, ReactNative } from '@valenced/react'
import {
	describeSettings,
	type PluginRow,
	pluginSettings,
	readPlugins,
	setPluginEnabled,
	uninstallPlugin,
} from './bridge'
import { ICONS } from './icons'
import { log, noteError, toast } from './log'

/**
 * The pre-login plugin manager.
 *
 * Everything it has to show lives inside its own modal. Discord's alert and
 * toast hosts sit in the app window underneath this modal, so an alert opened
 * from here is drawn behind the panel and a toast never reaches the eye: the
 * confirmation and every result are rendered as views of the panel instead.
 */

const { Text } = Design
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
	ok: '#248046',
	dim: 'rgba(0,0,0,0.6)',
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
	headerSide: { color: Colours.blurple, fontSize: 15, fontWeight: '600' },
	headerSlot: { minWidth: 56 },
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
	notice: {
		marginHorizontal: 16,
		marginBottom: 10,
		paddingVertical: 9,
		paddingHorizontal: 12,
		borderRadius: 8,
		backgroundColor: '#2b2d31',
		borderLeftWidth: 3,
		borderLeftColor: Colours.blurple,
	},
	noticeBad: { borderLeftColor: Colours.danger },
	noticeText: { color: Colours.title, fontSize: 13, lineHeight: 18 },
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
	dim: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: Colours.dim,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 28,
	},
	confirmCard: {
		width: '100%',
		backgroundColor: Colours.card,
		borderRadius: 14,
		padding: 20,
	},
	confirmTitle: { color: Colours.title, fontSize: 17, fontWeight: '700' },
	confirmBody: {
		color: Colours.muted,
		fontSize: 14,
		lineHeight: 20,
		marginTop: 8,
	},
	confirmActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		marginTop: 18,
	},
	btn: {
		height: 38,
		minWidth: 96,
		paddingHorizontal: 16,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: Colours.tile,
		marginLeft: 10,
	},
	btnDanger: { backgroundColor: Colours.danger },
	btnLabel: { color: Colours.title, fontSize: 15, fontWeight: '600' },
	settingsBody: { flex: 1 },
}

function describeRegistry(hidden: any): string {
	try {
		const list = hidden?.plugins?.internal?.pList
		if (!list || typeof list.get !== 'function') return 'unavailable'
		return `${typeof list.size === 'number' ? list.size : '?'} plugins`
	} catch {
		return 'unreadable'
	}
}

function subtitleOf(row: PluginRow): string {
	const bits: string[] = []
	if (row.version) bits.push(`v${row.version}`)
	if (row.essential) bits.push('Built-in')
	else if (row.internal) bits.push('Valenced')
	else if (row.author) bits.push(row.author)
	return bits.join(' · ')
}

/**
 * Holds one plugin's settings screen and keeps a crash in it from taking the
 * panel with it: a settings page written for Discord's settings stack may not
 * survive being drawn here, and the panel has to stay usable when it does not.
 */
class SettingsBoundary extends React.Component<
	{ onFail: (error: unknown) => void; children: any },
	{ failed: boolean }
> {
	state = { failed: false }

	static getDerivedStateFromError() {
		return { failed: true }
	}

	componentDidCatch(error: unknown) {
		this.props.onFail(error)
	}

	render() {
		return this.state.failed ? null : this.props.children
	}
}

const Navigation = ReactNavigationNative as any

/**
 * Valenced's own Plugins page, given the two things it reads from the settings
 * stack it usually lives in: a navigation object and a route. Everything else
 * it needs comes from the plugin registry it already uses.
 */
function ValencedPageHost({
	Component,
	onBlocked,
}: {
	Component: any
	onBlocked: (name: string) => void
}) {
	const navigation = React.useMemo(
		() => ({
			navigate: (name: string) => onBlocked(String(name)),
			setParams: () => {},
			setOptions: () => {},
			goBack: () => {},
			canGoBack: () => false,
			isFocused: () => true,
			addListener: () => () => {},
			removeListener: () => {},
			dispatch: () => {},
			getParent: () => undefined,
			getState: () => ({
				index: 0,
				routes: [{ key: 'login-buttons-plugins', name: 'Plugins' }],
				type: 'stack',
			}),
		}),
		[onBlocked],
	)
	const route = React.useMemo(
		() => ({ key: 'login-buttons-plugins', name: 'Plugins', params: {} }),
		[],
	)

	const page = React.createElement(Component, { onBrowse: () => onBlocked('browse') })
	const NavigationContext = Navigation?.NavigationContext
	const RouteContext = Navigation?.NavigationRouteContext

	if (!NavigationContext?.Provider || !RouteContext?.Provider) return page

	return React.createElement(
		NavigationContext.Provider,
		{ value: navigation },
		React.createElement(RouteContext.Provider, { value: route }, page),
	)
}

function PluginRowView({
	row,
	last,
	busy,
	onToggle,
	onSettings,
	onRemove,
}: {
	row: PluginRow
	last: boolean
	busy: boolean
	onToggle: () => void
	onSettings: () => void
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
			<Pressable onPress={onSettings} style={S.actionBtn} hitSlop={6}>
				<Image source={{ uri: ICONS.sliders }} style={S.glyph} />
			</Pressable>
			{!canRemove ? (
				<View style={S.actionBtn}>
					<Image source={{ uri: ICONS.lock }} style={S.glyph} />
				</View>
			) : (
				<Pressable onPress={busy ? undefined : onRemove} style={S.actionBtn} hitSlop={6}>
					<Image source={{ uri: ICONS.trash }} style={S.glyph} />
				</Pressable>
			)}
		</View>
	)
}

type SettingsView = { row: PluginRow; Component: any; api: any }
type Notice = { text: string; bad?: boolean }

export function PluginsPanel({
	visible,
	onClose,
	hidden,
	pluginsPage,
}: {
	visible: boolean
	onClose: () => void
	hidden: any
	pluginsPage: any
}) {
	const [rows, setRows] = React.useState<PluginRow[] | null>(null)
	const [query, setQuery] = React.useState('')
	const [busy, setBusy] = React.useState<string | null>(null)
	const [notice, setNotice] = React.useState<Notice | null>(null)
	const [pendingRemove, setPendingRemove] = React.useState<PluginRow | null>(null)
	const [settings, setSettings] = React.useState<SettingsView | null>(null)
	const [view, setView] = React.useState<'page' | 'list'>(
		typeof pluginsPage === 'function' ? 'page' : 'list',
	)

	const refresh = React.useCallback(() => {
		try {
			setRows(readPlugins())
		} catch (error) {
			noteError('readPlugins', error)
			setRows([])
			setNotice({ text: 'The plugin list could not be read', bad: true })
		}
	}, [])

	React.useEffect(() => {
		if (visible) {
			setView(typeof pluginsPage === 'function' ? 'page' : 'list')
			setSettings(null)
			setPendingRemove(null)
			setNotice(null)
			setQuery('')
			refresh()
			log('plugin list opened')
			log(`registry: ${describeRegistry(hidden)}`)
		}
	}, [visible, refresh])

	async function toggle(row: PluginRow) {
		setBusy(row.id)
		try {
			await setPluginEnabled(row.id, !row.enabled)
			log(`${row.enabled ? 'disabled' : 'enabled'} ${row.id}`)
			refresh()
			const text = row.enabled
				? `${row.name} disabled`
				: `${row.name} enabled, restart Discord to start it`
			setNotice({ text })
			toast(text)
		} catch (error) {
			noteError('setEnabled', error)
			setNotice({ text: `${row.name} could not be changed`, bad: true })
			toast(`${row.name} could not be changed`)
		} finally {
			setBusy(null)
		}
	}

	async function remove(row: PluginRow) {
		setPendingRemove(null)
		setBusy(row.id)
		try {
			await uninstallPlugin(row.id)
			log(`removed ${row.id}`)
			refresh()
			setNotice({ text: `${row.name} removed` })
			toast(`${row.name} removed`)
		} catch (error) {
			noteError('uninstall', error)
			setNotice({ text: `${row.name} could not be removed`, bad: true })
			toast(`${row.name} could not be removed`)
		} finally {
			setBusy(null)
		}
	}

	/**
	 * Opens a plugin's own settings page inside this panel.
	 *
	 * Navigating to it is not an option here: that route lives in Discord's
	 * settings stack, which does not exist before sign-in, so a navigate call
	 * from this screen is dropped without a word. The registry is asked for the
	 * component instead, and when it cannot be had the panel says so in a line
	 * of its own rather than a toast nobody can see.
	 */
	function openSettings(row: PluginRow) {
		const lookup = pluginSettings(hidden, row.id)
		log(describeSettings(lookup, row.id))

		if (lookup.state === 'ok') {
			setNotice(null)
			setSettings({
				row,
				Component: lookup.Component,
				api: lookup.api ?? {},
			})
			return
		}

		if (lookup.state === 'no-settings' && lookup.started === false) {
			setNotice({
				text: `${row.name} is turned off, so it has no settings to show. Turn it on and restart Discord`,
			})
			return
		}

		if (lookup.state === 'no-settings') {
			setNotice({ text: `${row.name} has no settings screen` })
			return
		}

		setNotice({
			text: `Settings for ${row.name} could not be found here. Open them from Settings > Valenced > Plugins after you sign in`,
			bad: true,
		})
	}

	function settingsFailed(row: PluginRow, error: unknown) {
		noteError(`settings for ${row.id}`, error)
		setSettings(null)
		setNotice({
			text: `${row.name} settings could not be shown here. Open them from Settings > Valenced > Plugins after you sign in`,
			bad: true,
		})
	}

	function pageFailed(error: unknown) {
		noteError('valenced page', error)
		setView('list')
		setNotice({
			text: 'Valenced\'s page could not be drawn here, so this is the simple list',
			bad: true,
		})
	}

	function blocked(name: string) {
		log(`valenced page asked for ${name}, which needs the settings stack`)
		setNotice({
			text: 'That screen opens from Settings > Valenced > Plugins after you sign in',
		})
	}

	function back() {
		if (pendingRemove) {
			setPendingRemove(null)
			return
		}
		if (settings) {
			setSettings(null)
			return
		}
		onClose()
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
			onRequestClose={back}
			statusBarTranslucent
		>
			<View style={S.screen}>
				{settings ? (
					<View style={S.settingsBody}>
						<View style={S.header}>
							<View style={S.headerSlot}>
								<Pressable onPress={() => setSettings(null)} hitSlop={12}>
									<Text style={S.headerSide}>Back</Text>
								</Pressable>
							</View>
							<Text style={S.headerTitle} numberOfLines={1}>
								{settings.row.name}
							</Text>
							<View style={S.headerSlot} />
						</View>
						<ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
							<SettingsBoundary
								key={settings.row.id}
								onFail={error => settingsFailed(settings.row, error)}
							>
								{React.createElement(settings.Component, { api: settings.api })}
							</SettingsBoundary>
						</ScrollView>
					</View>
				) : view === 'page' && typeof pluginsPage === 'function' ? (
					<View style={S.settingsBody}>
						<View style={S.header}>
							<View style={S.headerSlot}>
								<Pressable onPress={() => setView('list')} hitSlop={12}>
									<Text style={S.headerSide}>List</Text>
								</Pressable>
							</View>
							<Text style={S.headerTitle}>Plugins</Text>
							<View style={S.headerSlot}>
								<Pressable onPress={onClose} hitSlop={12}>
									<Text style={S.headerSide}>Done</Text>
								</Pressable>
							</View>
						</View>

						{notice ? (
							<View style={notice.bad ? { ...S.notice, ...S.noticeBad } : S.notice}>
								<Text style={S.noticeText}>{notice.text}</Text>
							</View>
						) : null}

						<View style={S.settingsBody}>
							<SettingsBoundary key="valenced-plugins-page" onFail={pageFailed}>
								<ValencedPageHost Component={pluginsPage} onBlocked={blocked} />
							</SettingsBoundary>
						</View>
					</View>
				) : (
					<>
						<View style={S.header}>
							<View style={S.headerSlot}>
								{typeof pluginsPage === 'function' ? (
									<Pressable onPress={() => setView('page')} hitSlop={12}>
										<Text style={S.headerSide}>Full</Text>
									</Pressable>
								) : null}
							</View>
							<Text style={S.headerTitle}>Plugins</Text>
							<View style={S.headerSlot}>
								<Pressable onPress={onClose} hitSlop={12}>
									<Text style={S.headerSide}>Done</Text>
								</Pressable>
							</View>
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

						{notice ? (
							<View style={notice.bad ? { ...S.notice, ...S.noticeBad } : S.notice}>
								<Text style={S.noticeText}>{notice.text}</Text>
							</View>
						) : null}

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
											onSettings={() => openSettings(row)}
											onRemove={() => setPendingRemove(row)}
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
					</>
				)}

				{pendingRemove ? (
					<View style={S.dim}>
						<View style={S.confirmCard}>
							<Text style={S.confirmTitle}>{`Remove ${pendingRemove.name}?`}</Text>
							<Text style={S.confirmBody}>
								{`${pendingRemove.name} and its saved data will be removed. This cannot be undone.`}
							</Text>
							<View style={S.confirmActions}>
								<Pressable
									onPress={() => setPendingRemove(null)}
									style={S.btn}
									hitSlop={6}
								>
									<Text style={S.btnLabel}>Cancel</Text>
								</Pressable>
								<Pressable
									onPress={() => remove(pendingRemove)}
									style={{ ...S.btn, ...S.btnDanger }}
									hitSlop={6}
								>
									<Text style={S.btnLabel}>Remove</Text>
								</Pressable>
							</View>
						</View>
					</View>
				) : null}
			</View>
		</Modal>
	)
}
