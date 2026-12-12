/**
 * The page the settings row opens: every installed plugin and theme, newest
 * release first, with the minute that version was published.
 */

import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { getPluginContributorName } from '@valenced/plugins/utils'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { api } from './api'
import { type Entry, bundledDates, firstReleaseOf, isCommunityImport, loadInstalled, resolveDates } from './data'
import { whenOf } from './format'
import { buildLog } from './log'
import { paletteFor, type Palette } from './palette'
import { sortedEntries, type SortMode } from './sort'
import { getSettings, getStorageError, settingsReady, updateSettings } from './store'
import { Page, useSettings } from './ui'

interface Nav {
	navigate?: (name: string) => void
	setOptions?: (options: { headerRight: () => ReactElement }) => void
}

const Row = ({
	entry,
	palette,
	date,
	time,
	last,
	imported,
	Icon,
}: {
	entry: Entry
	palette: Palette
	date: string
	time: string
	last: boolean
	imported?: boolean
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

			<View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
				<Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>
					{date}
				</Text>
				{imported ? <Text style={{ color: palette.muted, fontSize: 10 }}>Store import</Text> : null}
				{time ? (
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
						{time}
					</Text>
				) : null}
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
	const [unknown, setUnknown] = useState<string[]>([])
	const [diagnostics, setDiagnostics] = useState<string[]>([])
	const [lookingUp, setLookingUp] = useState(mode === 'updates')
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')
	const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	useEffect(() => () => clearTimeout(noticeTimer.current), [])

	useLayoutEffect(() => {
		if (mode !== 'updates') return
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
				if (mode !== 'updates') {
					setEntries(list)
					return
				}
				const known = { ...getSettings().dates, ...bundledDates(list) }
				updateSettings({ dates: known })
				setEntries(list)

				const resolved = await resolveDates(list, { dates: known }, (key, date) => {
					updateSettings({ dates: { ...getSettings().dates, [key]: date } })
				}, () => alive)
				if (!alive) return
				setUnknown(resolved.unknown)
				setDiagnostics(resolved.diagnostics)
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

	const dates = useMemo(() => {
		if (mode === 'updates') return settings.dates ?? {}
		return Object.fromEntries((entries ?? []).flatMap(entry => {
			const stamp = firstReleaseOf(entry)
			return stamp ? [[`${entry.id}@${entry.version}`, stamp]] : []
		}))
	}, [entries, mode, settings.dates])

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
					settings,
					unknown,
				}),
			)
			setNotice('Log copied to clipboard.')
			noticeTimer.current = setTimeout(() => setNotice(''), 3000)
		} catch (copyError) {
			setNotice(`Could not copy the log: ${String(copyError)}`)
		}
	}

	const open = (route: string) => {
		try {
			if (navigation?.navigate) {
				navigation.navigate(route)
				return
			}
		} catch {}
		setNotice('Could not open this page.')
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

				{entries ? <View accessibilityRole="radiogroup" accessibilityLabel="Sort plugins"
					style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
					{([['name', 'A to Z'], ['newest', 'Newest first']] as const).map(([value, label]: readonly [SortMode, string]) => {
						const selected = settings.sortOrder === value
						return <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected }}
							onPress={() => updateSettings({ sortOrder: value })}
							style={{ justifyContent: 'center', alignItems: 'center', minHeight: 44, paddingHorizontal: 14,
								borderRadius: 22, borderWidth: 1, borderColor: selected ? palette.blue : palette.line,
								backgroundColor: selected ? palette.header : palette.bg }}>
							<Text style={{ color: palette.text, fontWeight: selected ? '700' : '500' }}>{label}</Text>
						</Pressable>
					})}
				</View> : null}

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
								imported={(!!when.date || !!when.time) && isCommunityImport(entry, dates[`${entry.id}@${entry.version}`])}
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

				{unknown.length ? (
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
						{'. Shown as Date unknown rather than a guess.'}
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

			{mode === 'updates' ? <View style={{ paddingBottom: 20, paddingHorizontal: 12, paddingTop: 10 }}>
				<View style={{ flexDirection: 'row', alignItems: 'stretch', justifyContent: 'center', gap: 10 }}>
					{[[ReleaseRoute, 'Release Dates']].map(([route, label]) => (
						<Pressable key={route} accessibilityRole="button" onPress={() => open(route)} style={{
							alignItems: 'center', justifyContent: 'center', flexShrink: 1,
							backgroundColor: palette.header, borderRadius: 24, minHeight: 44,
							paddingHorizontal: 16, paddingVertical: 8,
						}}>
							<Text style={{ color: palette.text, fontSize: 14, fontWeight: '600', textAlign: 'center' }}>{label}</Text>
						</Pressable>
					))}
				</View>

				<Pressable
					accessibilityRole="button"
					onPress={copy}
					style={{
						alignItems: 'center',
						height: 42,
						justifyContent: 'center',
					}}
				>
					<Text style={{ color: palette.muted, fontSize: 14 }}>Copy log</Text>
				</Pressable>

				{notice ? (
					<Text
						style={{
							color: palette.muted,
							fontSize: 12,
							textAlign: 'center',
						}}
					>
						{notice}
					</Text>
				) : null}
			</View> : null}
		</View>
	)
}

export function ReleasesScreen(props: ScreenProps) {
	return <InformationScreen {...props} mode="releases" />
}
