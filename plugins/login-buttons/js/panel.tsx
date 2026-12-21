import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { React, ReactNative } from '@valenced/react'
import {
	describeSettings,
	hookPluginRoutes,
	type PluginRow,
	pluginSettings,
	readPlugins,
	setPluginEnabled,
	uninstallPlugin,
} from './bridge'
import { ICONS } from './icons'
import { useInsets } from './insets'
import { log, noteError, toast } from './log'

/**
 * The pre-login plugin manager.
 *
 * It draws Valenced's own Plugins page, the one its settings show, inside a
 * panel laid over the login screen. Two things follow from that, and both are
 * deliberate:
 *
 * It is a view in this screen's tree, not a native modal window. Discord draws
 * alerts and action sheets in the app window, so a modal panel covers them: the
 * options sheet and the uninstall confirmation would open behind it, which is
 * exactly what a modal panel caused. As a sibling view they open above it.
 *
 * The simple list underneath is a fallback for the case where Valenced's page
 * cannot be drawn at all, and for nothing else.
 */

const { Text } = Design
const { View, Pressable, ScrollView, TextInput, Image, BackHandler } = ReactNative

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
	dim: 'rgba(0,0,0,0.6)',
}

const S = {
	overlay: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: Colours.screen,
		zIndex: 20,
		elevation: 20,
	},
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
	body: { flex: 1 },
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
	// The page keeps its filter and sort choices in the route's params, so the
	// params are held here and the route is rebuilt when they change: the filter
	// sheet then does what it says instead of writing into nothing.
	const [params, setParams] = React.useState<any>({})

	const navigation = React.useMemo(
		() => ({
			navigate: (name: string) => onBlocked(String(name)),
			setParams: (next: any) =>
				setParams((previous: any) =>
					typeof next === 'function' ? next(previous) : { ...previous, ...next },
				),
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
				routes: [{ key: 'login-buttons-plugins', name: 'Plugins', params }],
				type: 'stack',
			}),
		}),
		[onBlocked, params],
	)
	const route = React.useMemo(
		() => ({ key: 'login-buttons-plugins', name: 'Plugins', params }),
		[params],
	)

	const page = React.createElement(Component, {
		onBrowse: () => onBlocked('browse'),
	})
	const NavigationContext = Navigation?.NavigationContext
	const RouteContext = Navigation?.NavigationRouteContext

	if (!NavigationContext?.Provider || !RouteContext?.Provider) return page

	return React.createElement(
		NavigationContext.Provider,
		{ value: navigation },
		React.createElement(RouteContext.Provider, { value: route }, page),
	)
}

/**
 * Holds one screen — a plugin's settings, or Valenced's page — and keeps a
 * crash in it from taking the panel with it.
 */
class Guarded extends React.Component<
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

type SettingsView = { id: string; name: string; Component: any; api: any }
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
	const [pageBroken, setPageBroken] = React.useState(false)
	const insets = useInsets()

	const showPage = typeof pluginsPage === 'function' && !pageBroken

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
			setSettings(null)
			setPendingRemove(null)
			setNotice(null)
			setQuery('')
			setPageBroken(false)
			refresh()
			log('plugin list opened')
			log(`registry: ${describeRegistry(hidden)}`)
		}
	}, [visible, refresh])

	// A plugin's settings, however it was asked for: our own row, or Valenced's
	// page and its options sheet, which navigate to the plugin's id.
	// `asked` is true when the request came from Valenced's page or its options
	// sheet rather than from our own row. A request for something that is not a
	// plugin is not ours to answer, so it is left to the app's navigator.
	const openSettingsRef = React.useRef<(id: string, asked: boolean) => boolean>(
		() => false,
	)
	openSettingsRef.current = (id: string, asked: boolean) => {
		const lookup = pluginSettings(hidden, id)
		log(describeSettings(lookup, id))

		if (lookup.state === 'ok') {
			setNotice(null)
			setSettings({
				id,
				name: lookup.name,
				Component: lookup.Component,
				api: lookup.api ?? {},
			})
			return true
		}

		if (lookup.state === 'no-settings' && lookup.started === false) {
			setNotice({
				text: `${lookup.name} is turned off, so it has no settings to show. Turn it on and restart Discord`,
			})
			return true
		}

		if (lookup.state === 'no-settings') {
			setNotice({ text: `${lookup.name} has no settings screen` })
			return true
		}

		// Not a plugin at all: let the app's own navigator have it.
		if (asked) return false

		setNotice({
			text: `Settings for ${id} could not be found here. Open them from Settings > Valenced > Plugins after you sign in`,
			bad: true,
		})
		return true
	}

	React.useEffect(() => {
		if (!visible) return
		const off = hookPluginRoutes(id => openSettingsRef.current(id, true))
		log('route hook installed for this panel')
		return () => {
			off()
			log('route hook released')
		}
	}, [visible])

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

	function pageFailed(error: unknown) {
		noteError('valenced page', error)
		setPageBroken(true)
		setNotice({
			text: "Valenced's page could not be drawn here, so this is the simple list",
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
			return true
		}
		if (settings) {
			setSettings(null)
			return true
		}
		onClose()
		return true
	}

	// The panel is a view, not a modal window, so the Android back button is ours
	// to answer: out of the confirmation, out of a settings screen, then closed.
	React.useEffect(() => {
		if (!visible) return
		const subscription = (BackHandler as any)?.addEventListener?.(
			'hardwareBackPress',
			() => back(),
		)
		return () => subscription?.remove?.()
	}, [visible, settings, pendingRemove])

	if (!visible) return null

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

	const noticeLine = notice ? (
		<View style={notice.bad ? { ...S.notice, ...S.noticeBad } : S.notice}>
			<Text style={S.noticeText}>{notice.text}</Text>
		</View>
	) : null

	return (
		<View style={S.overlay}>
			<View
				style={[
					S.screen,
					{
						paddingTop: insets.top,
						paddingLeft: insets.left,
						paddingRight: insets.right,
					},
				]}
			>
				{settings ? (
					<View style={S.body}>
						<View style={S.header}>
							<View style={S.headerSlot}>
								<Pressable onPress={() => setSettings(null)} hitSlop={12}>
									<Text style={S.headerSide}>Back</Text>
								</Pressable>
							</View>
							<Text style={S.headerTitle} numberOfLines={1}>
								{settings.name}
							</Text>
							<View style={S.headerSlot} />
						</View>
						<ScrollView
							contentContainerStyle={{ paddingBottom: 24 }}
						>
							<Guarded
								key={settings.id}
								onFail={error => {
									noteError(`settings for ${settings.id}`, error)
									setSettings(null)
									setNotice({
										text: `${settings.name} settings could not be shown here. Open them from Settings > Valenced > Plugins after you sign in`,
										bad: true,
									})
								}}
							>
								{React.createElement(settings.Component, { api: settings.api })}
							</Guarded>
						</ScrollView>
					</View>
				) : showPage ? (
					<View style={S.body}>
						<View style={S.header}>
							<View style={S.headerSlot} />
							<Text style={S.headerTitle}>Plugins</Text>
							<View style={S.headerSlot}>
								<Pressable onPress={onClose} hitSlop={12}>
									<Text style={S.headerSide}>Done</Text>
								</Pressable>
							</View>
						</View>
						{noticeLine}
						<View style={S.body}>
							<Guarded key="valenced-plugins-page" onFail={pageFailed}>
								<ValencedPageHost Component={pluginsPage} onBlocked={blocked} />
							</Guarded>
						</View>
					</View>
				) : (
					<>
						<View style={S.header}>
							<View style={S.headerSlot} />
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

						{noticeLine}

						<ScrollView
							contentContainerStyle={{ paddingBottom: 24 }}
						>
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
											onSettings={() => openSettingsRef.current(row.id, false)}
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
		</View>
	)
}
