/**
 * The page the settings row opens: every installed plugin and theme, newest
 * release first, with the minute that version was published.
 */

import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { getPluginContributorName } from '@valenced/plugins/utils'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { api } from './api'
import { type Entry, catalogDate, compareVersions, dateCacheKey, isCommunityImport, latestVersion, loadDateCatalog, loadInstalled, resolveMissingVersions, type DateCatalog } from './data'
import { whenOf } from './format'
import { buildLog } from './log'
import { releaseNotes } from './notes'
import { paletteFor, type Palette } from './palette'
import { sortedEntries } from './sort'
import SortChips from './sort-chips'
import { getSettings, getStorageError, settingsReady, updateSettings } from './store'
import { Page, useSettings } from './ui'

interface Nav {
	navigate?: (name: string) => void
	replace?: (name: string) => void
	setOptions?: (options: { headerRight: () => ReactElement }) => void
}

const Row = ({
	entry,
	palette,
	date,
	time,
	last,
	newer,
	ask,
	sourceLabel,
	Icon,
}: {
	entry: Entry
	palette: Palette
	date: string
	time: string
	last: boolean
	newer?: string
	ask?: () => void
	sourceLabel?: string
	Icon?: (props: {
		icon?: string
		size?: number
		tintColor?: string
	}) => ReactElement | null
}) => {
	const author = getPluginContributorName(entry.author) || 'unknown'
	const theme = entry.kind === 'theme'

	return (
		<View
			style={{
				alignItems: 'center',
				borderBottomColor: palette.line,
				borderBottomWidth: last ? 0 : 1,
				flexDirection: 'row',
				minHeight: 52,
				paddingHorizontal: 14,
				paddingVertical: 8,
			}}
		>
			<View
				style={{
					alignItems: 'center',
					height: 22,
					justifyContent: 'center',
					marginRight: 13,
					width: 22,
				}}
			>
				{Icon ? (
					<Icon icon={entry.icon} size={22} tintColor={palette.text} />
				) : null}
			</View>

			<View style={{ flex: 1 }}>
				<Text
					numberOfLines={1}
					style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}
				>
					{entry.name}
				</Text>
				<View
					style={{
						alignItems: 'center',
						flexDirection: 'row',
						marginTop: 2,
					}}
				>
					<Text numberOfLines={1} style={{ color: palette.muted, fontSize: 12 }}>
						{`v${entry.version} · by ${author}`}
					</Text>
					<View
						style={{
							backgroundColor: palette.line,
							borderRadius: 4,
							marginLeft: 6,
							paddingHorizontal: 5,
							paddingVertical: 2,
						}}
					>
						<Text
							style={{
								color: theme ? palette.blue : palette.dim,
								fontSize: 9,
								fontWeight: '700',
								letterSpacing: 0.5,
							}}
						>
							{theme ? 'THEME' : 'PLUGIN'}
						</Text>
					</View>
				</View>
			</View>

			<View style={{ alignItems: 'center', flexDirection: 'row', marginLeft: 8 }}>
				{ask ? (
					<Pressable
						accessibilityLabel={`What changed in ${entry.name}`}
						accessibilityRole="button"
						hitSlop={8}
						onPress={ask}
						style={{
							alignItems: 'center',
							height: 30,
							justifyContent: 'center',
							marginRight: 7,
							width: 22,
						}}
					>
						<View
							style={{
								alignItems: 'center',
								borderColor: palette.line,
								borderRadius: 9,
								borderWidth: 1,
								height: 18,
								justifyContent: 'center',
								width: 18,
							}}
						>
							<Text style={{ color: palette.muted, fontSize: 11, fontWeight: '700' }}>
								?
							</Text>
						</View>
					</Pressable>
				) : null}
				<View style={{ alignItems: 'flex-end' }}>
					<Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>
						{date}
					</Text>
					{sourceLabel ? <Text style={{ color: palette.muted, fontSize: 10 }}>{sourceLabel}</Text> : null}
					{time ? (
						<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
							{time}
						</Text>
					) : null}
					{newer ? (
						<Text style={{ color: palette.blue, fontSize: 10, marginTop: 2 }}>
							{`${newer} available`}
						</Text>
					) : null}
				</View>
			</View>
		</View>
	)
}

export const SettingsRoute = 'Plugins Information Settings'
export const ReleaseRoute = 'Plugins Information Release Dates'

type ScreenProps = { navigation?: Nav; mode?: 'updates' | 'releases' }

export default function InformationScreen({ navigation, mode = 'updates' }: ScreenProps) {
	const settings = useSettings()
	const palette = paletteFor(settings.theme)
	const [entries, setEntries] = useState<Entry[] | null>(null)
	const [catalog, setCatalog] = useState<DateCatalog | undefined>(undefined)
	const [diagnostics, setDiagnostics] = useState<string[]>([])
	const [lookingUp, setLookingUp] = useState(true)
	const [error, setError] = useState('')
	const [ask, setAsk] = useState<{ entry: Entry; version: string; installed: string } | null>(null)
	const [askNotes, setAskNotes] = useState<string | null | undefined>(undefined)
	const askToken = useRef('')
	const [notice, setNotice] = useState('')
	const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	useEffect(() => () => clearTimeout(noticeTimer.current), [])

	useLayoutEffect(() => {
		navigation?.setOptions?.({
			headerRight: () => (
				<Pressable accessibilityRole="button" accessibilityLabel="Plugin settings"
					onPress={() => navigation.navigate?.(SettingsRoute)}
					style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
					<TableRowAssetIcon name="SettingsIcon" />
				</Pressable>
			),
		})
	}, [mode, navigation])

	useEffect(() => {
		let alive = true

		settingsReady().then(loadInstalled)
			.then(async list => {
				if (!alive) return
				setEntries(list)
				let result: DateCatalog | undefined
				const notes: string[] = []
				try { result = await loadDateCatalog({ fresh: true }) }
				catch (failure) { notes.push(String(failure)) }
				if (!alive) return
				setCatalog(result)
				if (mode === 'updates') {
					const saved = getSettings().liveVersionDates ?? {}
					const pending = list.filter(entry => !catalogDate(entry, mode, result).stamp && !saved[dateCacheKey(entry)])
					const found: Record<string, string> = {}
					notes.push(...await resolveMissingVersions(pending, () => alive, (key, stamp) => {
						found[key] = stamp
					}))
					if (alive && Object.keys(found).length > 0) {
						updateSettings({ liveVersionDates: { ...getSettings().liveVersionDates, ...found } })
					}
				}
				if (!alive) return
				setDiagnostics(notes)
				setLookingUp(false)
			})
			.catch(error => {
				if (!alive) return
				const message = String((error as Error)?.message ?? error)
				setError(message)
				setLookingUp(false)
				updateSettings({
					lastError: message.slice(0, 8000),
					lastErrorAt: new Date().toISOString(),
				})
			})

		return () => {
			alive = false
		}
	}, [])

	const facts = useMemo(() => Object.fromEntries((entries ?? []).map(entry => {
		const fact = catalogDate(entry, mode, catalog)
		const version = `${entry.id}@${entry.version}`
		return [version, fact.stamp || mode !== 'updates' ? fact : { stamp: settings.liveVersionDates?.[dateCacheKey(entry)] }]
	})), [entries, mode, catalog, settings.liveVersionDates])
	const dates = useMemo(() => Object.fromEntries(Object.entries(facts).flatMap(([key, value]) =>
		value.stamp ? [[key, value.stamp]] : [],
	)), [facts])
	const unknown = Object.entries(facts).filter(([, value]) => !value.stamp).map(([key]) => key)

	const newerOf = (entry: Entry) => {
		const latest = latestVersion(entry, catalog)
		return latest && compareVersions(latest, entry.version) > 0 ? latest : undefined
	}

	const rows = useMemo(() => sortedEntries(entries ?? [], dates, settings.sortOrder), [entries, dates, settings.sortOrder])

	const Icon = api.pluginSettings?.components?.PluginIcon as
		| ((props: {
				icon?: string
				size?: number
				tintColor?: string
		  }) => ReactElement | null)
		| undefined

	const copy = () => {
		clearTimeout(noticeTimer.current)
		try {
			Clipboard.setString(
				buildLog({
					entries: rows,
					diagnostics,
					lookingUp,
					error: [error, getStorageError()].filter(Boolean).join('; '),
					settings: { ...settings, dates },
					unknown,
				}),
			)
			setNotice('Log copied to clipboard.')
			noticeTimer.current = setTimeout(() => setNotice(''), 3000)
		} catch (copyError) {
			setNotice(`Could not copy the log: ${String(copyError)}`)
		}
	}

	const switchPage = () => {
		try {
			if (navigation?.replace) {
				// Both lists occupy the same Settings stack slot. The native back
				// button therefore leaves the plugin, not the previous list.
				navigation.replace(mode === 'updates' ? ReleaseRoute : 'Plugins Information')
				return
			}
		} catch {}
		setNotice('Could not open this page.')
	}

	const askAbout = (entry: Entry) => {
		const version = latestVersion(entry, catalog) ?? entry.version
		const token = `${entry.id}@${version}`
		askToken.current = token
		setAsk({ entry, version, installed: entry.version })
		setAskNotes(undefined)
		releaseNotes(entry, version)
			.then(text => {
				if (askToken.current === token) setAskNotes(text)
			})
			.catch(() => {
				if (askToken.current === token) setAskNotes(null)
			})
	}

	const closeAsk = () => {
		askToken.current = ''
		setAsk(null)
	}

	const count = rows.length
	const header = !entries ? 'Reading installed plugins…'
		: mode === 'releases' ? `First recorded release in each Valenced store · ${count} installed`
		: `Installed version dates · ${count} installed`

	return (
		<View style={{ backgroundColor: palette.bg, flex: 1 }}>
			<Page palette={palette}>
				<Text style={{ color: palette.muted, fontSize: 13, marginBottom: 10 }}>
					{header}
				</Text>

				{entries ? <SortChips order={settings.sortOrder} palette={palette}
					select={sortOrder => updateSettings({ sortOrder })} /> : null}

				<View
					style={{
						backgroundColor: palette.card,
						borderRadius: 12,
						overflow: 'hidden',
					}}
				>
					{rows.map((entry, index) => {
						const when = whenOf(
							dates[`${entry.id}@${entry.version}`],
							settings,
						)
						return (
							<Row
								date={lookingUp && when.unknown ? 'Checking date…' : when.date}
								entry={entry}
								ask={dates[`${entry.id}@${entry.version}`] ? () => askAbout(entry) : undefined}
								newer={newerOf(entry)}
								sourceLabel={!(when.date || when.time) ? undefined : facts[`${entry.id}@${entry.version}`]?.deployed ? (mode === 'releases' ? 'First store deployment' : 'Version first deployed') : isCommunityImport(entry, dates[`${entry.id}@${entry.version}`]) ? 'Store import' : undefined}
								Icon={Icon}
								key={entry.id}
								last={index === rows.length - 1}
								palette={palette}
								time={when.time}
							/>
						)
					})}

					{entries === null ? (
						<View
							style={{
								alignItems: 'center',
								paddingVertical: 22,
							}}
						>
							<ActivityIndicator color={palette.blue} />
						</View>
					) : null}

					{entries !== null && rows.length === 0 ? (
						<Text
							style={{
								color: palette.muted,
								fontSize: 14,
								padding: 16,
							}}
						>
							No installed plugins found.
						</Text>
					) : null}
				</View>

				{!lookingUp && unknown.length ? (
					<Text
						style={{
							color: palette.muted,
							fontSize: 12,
							lineHeight: 17,
							marginTop: 10,
							paddingHorizontal: 4,
						}}
					>
						{'No release date for '}
						{unknown.length === 1 ? 'one plugin' : `${unknown.length} plugins`}
						{'. No public date was verified.'}
					</Text>
				) : null}

				{error ? (
					<Text
						style={{
							color: palette.red,
							fontSize: 12,
							marginTop: 10,
							paddingHorizontal: 4,
						}}
					>
						{error}
					</Text>
				) : null}
			</Page>

			{ask ? (
				<Pressable
					accessibilityLabel="Close"
					accessibilityRole="button"
					onPress={closeAsk}
					style={{
						alignItems: 'center',
						backgroundColor: 'rgba(0,0,0,0.55)',
						bottom: 0,
						elevation: 24,
						justifyContent: 'center',
						left: 0,
						padding: 24,
						position: 'absolute',
						right: 0,
						top: 0,
						zIndex: 20,
					}}
				>
					<View
						onStartShouldSetResponder={() => true}
						style={{
							backgroundColor: palette.card,
							borderColor: palette.line,
							borderRadius: 14,
							borderWidth: 1,
							padding: 16,
							width: '100%',
						}}
					>
						<Text style={{ color: palette.text, fontSize: 16, fontWeight: '700' }}>
							{ask.entry.name}
						</Text>
						<Text style={{ color: palette.muted, fontSize: 12, marginTop: 4 }}>
							{ask.version === ask.installed
								? `Version ${ask.version}`
								: `Version ${ask.version} · you have ${ask.installed}`}
						</Text>
						{askNotes === undefined ? (
							<ActivityIndicator color={palette.blue} style={{ marginTop: 16 }} />
						) : (
							<ScrollView style={{ marginTop: 12, maxHeight: 280 }}>
								<Text
									style={{
										color: askNotes ? palette.text : palette.muted,
										fontSize: 13,
										lineHeight: 19,
									}}
								>
									{askNotes ?? `The store published no notes for ${ask.version}.`}
								</Text>
							</ScrollView>
						)}
						<View style={{ alignItems: 'flex-end', marginTop: 16 }}>
							<Pressable
								accessibilityRole="button"
								onPress={closeAsk}
								style={{
									backgroundColor: palette.header,
									borderRadius: 9,
									paddingHorizontal: 18,
									paddingVertical: 9,
								}}
							>
								<Text style={{ color: palette.text, fontSize: 14, fontWeight: '700' }}>
									OK
								</Text>
							</Pressable>
						</View>
					</View>
				</Pressable>
			) : null}

			<View style={{ paddingBottom: 8, paddingHorizontal: 12, paddingTop: 2 }}>
				<View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
					<Pressable accessibilityRole="button" onPress={switchPage} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', flexShrink: 1 }}>
						<Text style={{ color: palette.text, fontSize: 14, textAlign: 'center' }}>{mode === 'updates' ? 'Release Dates' : 'Plugins Information'}</Text>
					</Pressable>
					<Pressable accessibilityRole="button" onPress={copy}
						style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', flexShrink: 1 }}>
						<Text style={{ color: palette.muted, fontSize: 14, textAlign: 'center' }}>Copy log</Text>
					</Pressable>
				</View>
				{notice ? <Text accessibilityLiveRegion="polite" style={{ color: palette.muted, fontSize: 12, textAlign: 'center' }}>{notice}</Text> : null}
			</View>
		</View>
	)
}

export function ReleasesScreen(props: ScreenProps) {
	return <InformationScreen {...props} mode="releases" />
}
