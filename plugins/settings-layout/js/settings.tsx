import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useEffect, useMemo, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import EditScreen, { EditBoundary } from './edit'
import {
	DefaultSettings,
	VERSION,
	clearedLayout,
	compactSections,
	lockedLabels,
	type Section,
	type Settings,
} from './layout'
import {
	blocklist,
	diagnostics,
	lastSeen,
	refreshSnapshot,
	resolveTitle,
	status,
} from './patch'
import { rowStatus as settingsRow } from './row'
import { probeBlocklist } from './blocklist'
import { flushWrites, readSettings, storageStatus, writeSettings } from './write'
import { askDiscordToRebuild } from './refresh'
import Guide from './guide'
import { paletteFor, paletteKey, themeChoices, type Palette } from './theme'
import ThemeScreen from './themeScreen'
import { liveSettings, notify, setLiveSettings, subscribe } from './state'
import type { ComponentType, ReactNode } from 'react'
import type { PluginApi } from '@valenced/plugins/types'


type Props = {
	api?: PluginApi<{ jsonStorage: Settings }>
	/** Opens the layout editor as its own screen instead of a view in here. */
	onEditLayout?: () => void
}

/**
 * The little pieces below are plain helpers, not components of their own, so
 * they read the styles the screen last drew with.
 */
type Styles = ReturnType<typeof makeStyles>

let activeStyles: Styles | null = null

function helperStyles(): Styles {
	if (!activeStyles) activeStyles = makeStyles(paletteFor(undefined))
	return activeStyles
}

export default function SettingsScreen(props: Props) {
	try {
		return <Screen {...props} />
	} catch (error) {
		const fallback = makeStyles(paletteFor(undefined))
		return (
			<View style={fallback.page}>
				<Text style={fallback.cardTitle}>Settings Layout</Text>
				<Text style={fallback.body}>
					The settings screen could not be drawn: {String(error)}
				</Text>
			</View>
		)
	}
}

function Screen({ api, onEditLayout }: Props) {
	const used = api?.jsonStorage?.use?.()
	// Read the live copy, not the stored one: a pick has to show on this screen
	// straight away, before the write reaches the disk.
	const stored = (used ?? liveSettings(readSettings)) as Partial<Settings>
	const settings: Settings = { ...DefaultSettings, ...stored }
	const C = paletteFor(settings.theme)
	const styles = useMemo(() => makeStyles(C), [paletteKey(C)])
	activeStyles = styles
	const [view, setView] = useState<'main' | 'deleted' | 'edit' | 'theme'>('main')
	const [tutorial, setTutorial] = useState(false)
	const [search, setSearch] = useState('')
	const [resetAsk, setResetAsk] = useState(false)

	// Opened from Discord's Settings row there is no api to subscribe with, and
	// a write would only show after the page was closed and opened again.
	const [, redraw] = useState(0)
	useEffect(() => subscribe(() => redraw(value => value + 1)), [])

	// The stored layout is loaded after the plugin starts, so the builder's
	// captured copy has to be filled again once the page has it.
	useEffect(() => {
		refreshSnapshot({ ...settings })
	}, [])
	const [notice, setNotice] = useState<string | null>(null)

	// Used for things that are not the layout: no refresh, no re-render storm.
	const writeQuiet = (next: Settings) => {
		diagnostics.rebuiltAfterChange = 'no'
		writeSettings(next)
	}

	const write = (next: Settings) => {
		diagnostics.rebuiltAfterChange = 'no'
		// Hand the new removals to the row builder straight away, so a delete
		// shows up in Settings without needing a Save first.
		refreshSnapshot(next)
		writeSettings(next)
	}

	// Valenced's own group can be moved but never removed, so anything stored
	// against it is ignored and left out of the list below.
	const locked = lockedLabels(lastSeen.sections)
	const query = search.trim().toLowerCase()
	const matches = (text: string) =>
		query.length === 0 || text.toLowerCase().includes(query)

	const shownGroups = settings.hiddenGroups.filter(
		label => !locked.includes(label) && matches(label),
	)
	const shownRows = settings.hiddenRows.filter(
		row =>
			!locked.includes(row.group) &&
			(matches(resolveTitle(row.id)) || matches(row.group)),
	)

	const hiddenCount = shownGroups.length + shownRows.length

	const copyLog = () => {
		const now = probeBlocklist()
		const text = [
			`Settings Layout ${VERSION}`,
			`List patch: ${status.overview ? 'on' : 'off'}`,
			`Titles: ${status.titles ? 'on' : 'off'}`,
			`Edit mode: ${settings.editMode ? 'on' : 'off'}`,
			`Removed: ${settings.hiddenGroups.length} groups, ${settings.hiddenRows.length} settings`,
			`refreshSettings callable: ${diagnostics.refresh}`,
			`Hidden in settings: ${diagnostics.hiddenGroups} groups, ${diagnostics.hiddenRows} settings`,
			`Sections: ${diagnostics.sectionsIn} in, ${diagnostics.sectionsOut} out`,
			`Rows: ${diagnostics.rowsIn} in, ${diagnostics.rowsOut} out`,
			`Builder ran after last change: ${diagnostics.rebuiltAfterChange}`,
			`Storage loaded: ${storageStatus.loaded}, writes: ${storageStatus.writes}, last: ${storageStatus.lastWrite}`,
			`Settings row: ${settingsRow.state} (section: ${settingsRow.section})`,
			`Section items: ${settingsRow.detail || 'none'}`,
			`Blocklist store: ${blocklist.state}`,
			`Settings the builder used: ${diagnostics.source}`,
			`Removals the builder sees: ${diagnostics.removals}`,
			`Removal labels: ${diagnostics.removalSample || 'none'}`,
			`Row labels sampled: ${diagnostics.rowSample || 'none'}`,
			`Blocklist write: base ${blocklist.base}, ours ${blocklist.ours}, after ${blocklist.afterSize}, ours present: ${blocklist.afterHas}, same instance: ${blocklist.sameInstance}`,
			`Ids we added: ${blocklist.ours} (${blocklist.sample || 'none'})`,
			`Store right now: ${now.size} ids, ours present: ${now.has}`,
			`Builder was handed: ${diagnostics.receivedSize} ids, ours present: ${diagnostics.receivedHasOurs}`,
			`Tree has our id: ${diagnostics.treeHasOurs} (tree sample: ${diagnostics.treeSample || 'none'})`,
			`Known list: ${sections.length} groups, ${settings.sectionsSnapshot?.length ?? 0} saved`,
			'',
			settings.lastError
				? `Last error at ${settings.lastErrorAt ?? 'an unknown time'}:\n${settings.lastError}`
				: 'No error was recorded.',
		].join('\n')

		try {
			Clipboard.setString(text)
			setNotice('Log copied to the clipboard.')
		} catch (error) {
			setNotice(`Could not copy the log: ${String(error)}`)
		}
	}

	// The editor needs the list even when Discord's Settings has not been drawn
	// in this session, so it falls back to the last copy the plugin saw.
	const live = lastSeen.sections
	const sections: Section[] =
		live.length > 0 ? live : (settings.sectionsSnapshot ?? [])

	const groups = lastSeen.sections
		.map(section => (typeof section.label === 'string' ? section.label : ''))
		.filter(Boolean)

	if (view === 'edit') {
		return (
			<View style={styles.shell}>
				<EditBoundary palette={C}>
					<EditScreen
						sections={lastSeen.raw.length > 0 ? lastSeen.raw : sections}
						removedGroups={settings.hiddenGroups}
						removedRows={settings.hiddenRows}
						onRestoreBlocked={() => setNotice('Restore the group first.')}
						notice={notice ?? undefined}
						onOpenSettings={() => setView('main')}
						onBack={() => setView('main')}
						onRestoreGroup={label =>
							write({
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
								write({
									...settings,
									hiddenRows: settings.hiddenRows.filter(
										row => !(row.group === label && row.id === id),
									),
								})
								return
							}

							const shown = settings.shownRows.filter(
								row => !(row.group === label && row.id === id),
							)
							write({ ...settings, shownRows: [...shown, { group: label, id }] })
						}}
						titleOf={resolveTitle}
						theme={settings.theme}
						locked={label => locked.includes(label)}
						onDone={(order, rows, hidden) => {
							write({
								...settings,
								groups: order,
								rows: { ...settings.rows, ...rows },
								hiddenGroups: hidden.groups,
								hiddenRows: hidden.rows,
								editMode: false,
							})
							void flushWrites()
							setNotice('Saved')
							setView('main')
						}}
						onDeleteGroup={label =>
							write({
								...settings,
								hiddenGroups: [
									...settings.hiddenGroups.filter(item => item !== label),
									label,
								],
							})
						}
						onDeleteRow={(label, id) =>
							write({
								...settings,
								hiddenRows: [
									...settings.hiddenRows.filter(
										row => !(row.group === label && row.id === id),
									),
									{ group: label, id },
								],
							})
						}
					/>
				</EditBoundary>
			</View>
		)
	}

	if (view === 'theme') {
		return (
			<View style={styles.shell}>
				<ThemeScreen
					choices={themeChoices()}
					current={settings.theme ?? 'dark'}
					sections={sections}
					titleOf={resolveTitle}
					C={C}
					onPick={value => {
						writeQuiet({ ...settings, theme: value as Settings['theme'] })
						notify()
					}}
					onBack={() => setView('main')}
				/>
			</View>
		)
	}

	if (view === 'deleted') {
		return (
			<View style={styles.shell}>
				<ScrollView contentContainerStyle={styles.page}>
					<Pressable onPress={() => setView('main')} style={styles.backRow}>
						<Text style={styles.backText}>‹ Settings Layout</Text>
					</Pressable>

					{notice ? <Banner text={notice} /> : null}

					<TextInput
						value={search}
						onChangeText={setSearch}
						placeholder="Search removed items"
						placeholderTextColor={C.dim}
						style={styles.search}
					/>

					<Text style={styles.sectionLabel}>Groups</Text>
					<View style={styles.card}>
						{shownGroups.length === 0 ? (
							<Empty text="No groups removed." />
						) : (
							shownGroups.map(label => (
								<View key={label} style={styles.row}>
									<Text style={styles.rowText} numberOfLines={1}>
										{label}
									</Text>
									<Restore
										onPress={() => {
											write({
												...settings,
												hiddenGroups: settings.hiddenGroups.filter(
													item => item !== label,
												),
											})
											setNotice(`${label} restored to its place.`)
										}}
									/>
								</View>
							))
						)}
					</View>

					<Text style={styles.sectionLabel}>Settings</Text>
					<View style={styles.card}>
						{shownRows.length === 0 ? (
							<Empty text="No settings removed." />
						) : (
							shownRows.map(row => (
								<View key={`${row.group}-${row.id}`} style={styles.row}>
									<View style={{ flex: 1 }}>
										<Text style={styles.rowText} numberOfLines={1}>
											{resolveTitle(row.id)}
										</Text>
										<Text style={styles.rowSub}>From {row.group}</Text>
									</View>
									<Restore
										onPress={() => {
											write({
												...settings,
												hiddenRows: settings.hiddenRows.filter(
													item =>
														!(item.group === row.group && item.id === row.id),
												),
											})
											setNotice(`${resolveTitle(row.id)} restored to its place.`)
										}}
									/>
								</View>
							))
						)}
					</View>

					{hiddenCount > 1 ? (
						<Pressable
							style={styles.secondary}
							onPress={() => {
								write({ ...settings, hiddenGroups: [], hiddenRows: [] })
								setNotice('Everything is back in Settings.')
							}}
						>
							<Text style={styles.secondaryText}>Restore all</Text>
						</Pressable>
					) : null}

					<Text style={styles.foot}>
						Removed items stay here until you restore them. Nothing is uninstalled
						and your account is never touched.
					</Text>
				</ScrollView>
			</View>
		)
	}

	return (
		<View style={styles.shell}>
			<ScrollView contentContainerStyle={styles.page}>
				{notice ? <Banner text={notice} /> : null}

				<View style={styles.card}>
					<Text style={styles.cardTitle}>Edit layout</Text>
					<Text style={styles.body}>
						Opens the list here so you can move things around. Your changes
						apply to Discord’s Settings as soon as you press Done.
					</Text>
					{diagnostics.rebuiltAfterChange === 'no' &&
					settings.hiddenGroups.length + settings.hiddenRows.length > 0 ? (
						<Text style={styles.body}>
							Discord draws its Settings list once and keeps it. If a removal is
							not showing there yet, close Discord and open it again.
						</Text>
					) : null}
					<Pressable
						style={styles.primary}
						onPress={() => {
							if (live.length > 0)
								writeQuiet({
									...settings,
									sectionsSnapshot: compactSections(live),
								})
							if (onEditLayout) {
								onEditLayout()
								return
							}
							setView('edit')
						}}
					>
						<Text style={styles.primaryText}>Edit layout</Text>
					</Pressable>
				</View>

				<Text style={styles.sectionLabel}>Groups, in your order</Text>
				<View style={styles.card}>
					{groups.length === 0 ? (
						<Empty text="Open Discord’s Settings once, then come back here." />
					) : (
						groups.map((label, index) => (
							<View key={label} style={styles.row}>
								<Text style={styles.index}>{index + 1}</Text>
								<Text style={styles.rowText} numberOfLines={1}>
									{label}
								</Text>
								{settings.hiddenGroups.includes(label) &&
								!locked.includes(label) ? (
									<Text style={styles.tinyRed}>removed</Text>
								) : null}
							</View>
						))
					)}
				</View>

				<Text style={styles.sectionLabel}>Removed</Text>
				<Pressable style={styles.card} onPress={() => setView('deleted')}>
					<View style={styles.row}>
						<Text style={styles.rowText}>Deleted items</Text>
						<View style={styles.badge}>
							<Text style={styles.badgeText}>{hiddenCount}</Text>
						</View>
						<Text style={styles.chev}>›</Text>
					</View>
				</Pressable>

				<Text style={styles.sectionLabel}>Start over</Text>
				<View style={styles.card}>
					<Text style={styles.body}>
						Puts Discord’s Settings back exactly as they ship: its own order,
						and every removed row and group back. This throws away your layout
						and cannot be undone.
					</Text>
					{resetAsk ? (
						<>
							<Pressable
								style={styles.primary}
								onPress={() => {
									write(clearedLayout(settings))
									setResetAsk(false)
									setNotice('Discord’s Settings are back to default.')
								}}
							>
								<Text style={styles.primaryText}>Yes, restore everything</Text>
							</Pressable>
							<Pressable style={styles.secondary} onPress={() => setResetAsk(false)}>
								<Text style={styles.secondaryText}>Keep my layout</Text>
							</Pressable>
						</>
					) : (
						<Pressable style={styles.secondary} onPress={() => setResetAsk(true)}>
							<Text style={styles.secondaryText}>Restore to default</Text>
						</Pressable>
					)}
				</View>

				<Text style={styles.sectionLabel}>Theme</Text>
				<View style={styles.card}>
					<Text style={styles.cardTitle}>
						{themeChoices().find(item => item.value === (settings.theme ?? 'dark'))
							?.label ?? 'Dark'}
					</Text>
					<Pressable
						style={styles.secondary}
						onPress={() => setView('theme')}
					>
						<Text style={styles.secondaryText}>Edit Plugin Theme</Text>
					</Pressable>
					<Text style={styles.tiny}>
						Changes this plugin only. Discord stays as it is.
					</Text>
				</View>

				<Text style={styles.sectionLabel}>Hold to move</Text>
				<View style={styles.card}>
					<Text style={styles.body}>
						Press and hold a group or a row until it lifts, drag it where you
						want it, then press Done to save.
					</Text>
					{tutorial ? (
						<>
							<Guide palette={C} />
							<Pressable
								style={styles.secondary}
								onPress={() => {
									setTutorial(false)
									writeQuiet({ ...settings, guideSeen: true })
								}}
							>
								<Text style={styles.secondaryText}>Hide tutorial</Text>
							</Pressable>
						</>
					) : (
						<Pressable style={styles.secondary} onPress={() => setTutorial(true)}>
							<Text style={styles.secondaryText}>Tutorial</Text>
						</Pressable>
					)}
				</View>

				<Text style={styles.sectionLabel}>Something went wrong?</Text>
				<View style={styles.card}>
					<Text style={styles.body}>
						{settings.lastError
							? 'The last error is saved here. Copy it and send it over instead of typing it out.'
							: 'No error has been recorded yet. The button copies the plugin state anyway.'}
					</Text>
					<Pressable style={styles.secondary} onPress={copyLog}>
						<Text style={styles.secondaryText}>Copy log</Text>
					</Pressable>
				</View>

				{status.overview ? null : (
					<Text style={styles.warn}>
						{status.error ||
							'Discord’s Settings list was not found yet. Open Settings once, then come back.'}
					</Text>
				)}
			</ScrollView>
		</View>
	)
}

function Banner({ text }: { text: string }) {
	return (
		<View style={helperStyles().banner}>
			<Text style={helperStyles().bannerText}>{text}</Text>
		</View>
	)
}

function Empty({ text }: { text: string }) {
	return (
		<View style={helperStyles().row}>
			<Text style={helperStyles().rowSub}>{text}</Text>
		</View>
	)
}

function Restore({ onPress }: { onPress: () => void }) {
	return (
		<Pressable style={helperStyles().restore} onPress={onPress}>
			<Text style={helperStyles().restoreText}>Restore</Text>
		</Pressable>
	)
}

const makeStyles = (C: Palette) =>
	StyleSheet.create({
	shell: { flex: 1, backgroundColor: C.bg },
	page: {
		paddingHorizontal: 8,
		paddingTop: 4,
		paddingBottom: 16,
		flexGrow: 1,
		backgroundColor: C.bg,
	},
	card: {
		backgroundColor: C.card,
		borderRadius: 12,
		overflow: 'hidden',
		marginBottom: 6,
	},
	cardTitle: { color: C.text, fontSize: 16, fontWeight: '700', padding: 14, paddingBottom: 4 },
	body: { color: C.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 14, paddingBottom: 12 },
	sectionLabel: {
		color: C.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 1,
		textTransform: 'uppercase',
		marginTop: 16,
		marginBottom: 6,
		marginLeft: 6,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: 48,
		paddingHorizontal: 14,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: C.line,
	},
	rowText: { color: C.text, fontSize: 15, flex: 1 },
	rowSub: { color: C.dim, fontSize: 12, paddingHorizontal: 14, paddingVertical: 12 },
	index: { color: C.dim, fontSize: 13, width: 26 },
	chev: { color: C.dim, fontSize: 18, marginLeft: 8 },
	badge: {
		backgroundColor: C.red,
		borderRadius: 10,
		minWidth: 22,
		paddingHorizontal: 6,
		paddingVertical: 1,
		alignItems: 'center',
	},
	badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
	primary: {
		backgroundColor: C.blue,
		borderRadius: 10,
		margin: 14,
		marginTop: 4,
		paddingVertical: 13,
		alignItems: 'center',
	},
	primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
	search: {
		backgroundColor: C.header,
		borderRadius: 8,
		paddingHorizontal: 12,
		paddingVertical: 10,
		color: C.text,
		fontSize: 14,
		marginTop: 8,
	},
	themeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingVertical: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: C.line,
	},
	check: { color: C.blue, fontSize: 15, fontWeight: '700' },
	tiny: { color: C.dim, fontSize: 11, marginTop: 8 },
	secondary: {
		backgroundColor: C.header,
		borderRadius: 10,
		margin: 14,
		marginTop: 4,
		paddingVertical: 13,
		alignItems: 'center',
	},
	secondaryText: { color: C.text, fontSize: 15, fontWeight: '700' },
	restore: {
		backgroundColor: C.header,
		borderRadius: 8,
		paddingHorizontal: 14,
		paddingVertical: 7,
		marginLeft: 8,
	},
	restoreText: { color: C.text, fontSize: 13, fontWeight: '700' },
	banner: {
		backgroundColor: 'rgba(35,165,90,0.14)',
		borderColor: C.green,
		borderWidth: 1,
		borderRadius: 10,
		padding: 12,
		marginBottom: 14,
	},
	bannerText: { color: '#d7f5e3', fontSize: 13, fontWeight: '600' },
	warn: { color: '#f0b232', fontSize: 12, lineHeight: 18, marginTop: 14, marginHorizontal: 4 },
	foot: { color: C.dim, fontSize: 12, lineHeight: 18, marginTop: 18, marginHorizontal: 4 },
	tinyRed: { color: C.red, fontSize: 11, fontWeight: '700' },
	backRow: { paddingVertical: 10 },
	backText: { color: C.blue, fontSize: 14, fontWeight: '700' },
})
