/**
 * The page the settings row opens: every installed plugin and theme, newest
 * release first, with the minute that version was published.
 */

import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { getPluginContributorName } from '@valenced/plugins/utils'
import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { api } from './api'
import { type Entry, loadInstalled, resolveDates } from './data'
import { whenOf } from './format'
import { buildLog } from './log'
import { paletteFor, type Palette } from './palette'
import { updateSettings } from './store'
import { Page, useSettings } from './ui'

interface Nav {
	navigate?: (name: string) => void
}

const Row = ({
	entry,
	palette,
	date,
	time,
	last,
	Icon,
}: {
	entry: Entry
	palette: Palette
	date: string
	time: string
	last: boolean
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
				{time ? (
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
						{time}
					</Text>
				) : null}
			</View>
		</View>
	)
}

export default function InformationScreen(props: { navigation?: Nav }) {
	const settings = useSettings()
	const palette = paletteFor(settings.theme)
	const [entries, setEntries] = useState<Entry[] | null>(null)
	const [unknown, setUnknown] = useState<string[]>([])
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')

	useEffect(() => {
		let alive = true

		loadInstalled()
			.then(async list => {
				if (!alive) return
				setEntries(list)

				const resolved = await resolveDates(list, {
					artifacts: settings.artifacts,
					dates: settings.dates,
				})
				if (!alive) return

				setUnknown(resolved.unknown)
				updateSettings({
					artifacts: resolved.artifacts,
					dates: resolved.dates,
				})
			})
			.catch(error => {
				if (!alive) return
				const message = String((error as Error)?.message ?? error)
				setError(message)
				updateSettings({
					lastError: message.slice(0, 8000),
					lastErrorAt: new Date().toISOString(),
				})
			})

		return () => {
			alive = false
		}
	}, [])

	const rows = useMemo(() => {
		const list = [...(entries ?? [])]
		const dateOf = (entry: Entry) => settings.dates?.[`${entry.id}@${entry.version}`]

		list.sort((a, b) => {
			const left = dateOf(a)
			const right = dateOf(b)
			if (left && right && left !== right) return left < right ? 1 : -1
			if (left && !right) return -1
			if (!left && right) return 1
			return a.name.localeCompare(b.name)
		})

		return list
	}, [entries, settings.dates])

	const Icon = api.pluginSettings?.components?.PluginIcon as
		| ((props: {
				icon?: string
				size?: number
				tintColor?: string
		  }) => ReactElement | null)
		| undefined

	const copy = () => {
		try {
			Clipboard.setString(
				buildLog({
					entries: rows,
					error,
					settings,
					unknown,
				}),
			)
			setNotice('Log copied to the clipboard.')
		} catch (copyError) {
			setNotice(`Could not copy the log: ${String(copyError)}`)
		}
	}

	const openPlugins = () => {
		try {
			const nav = props?.navigation
			if (nav?.navigate) {
				nav.navigate('Valenced Plugins')
				return
			}
		} catch {}

		setNotice('Open Settings > Valenced > Plugins for the same list.')
	}

	const count = rows.length
	const header = entries
		? `Newest first · ${count} installed`
		: 'Reading installed plugins…'

	return (
		<View style={{ backgroundColor: palette.bg, flex: 1 }}>
			<Page palette={palette}>
				<Text style={{ color: palette.muted, fontSize: 13, marginBottom: 10 }}>
					{header}
				</Text>

				<View
					style={{
						backgroundColor: palette.card,
						borderRadius: 12,
						overflow: 'hidden',
					}}
				>
					{rows.map((entry, index) => {
						const when = whenOf(
							settings.dates?.[`${entry.id}@${entry.version}`],
							settings,
						)
						return (
							<Row
								date={when.date}
								entry={entry}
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
						{': its store does not publish one that can be read. Shown as Date unknown rather than a guess.'}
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

			<View
				style={{
					paddingBottom: 20,
					paddingHorizontal: 12,
					paddingTop: 10,
				}}
			>
				<Pressable
					accessibilityRole="button"
					onPress={openPlugins}
					style={{
						alignItems: 'center',
						backgroundColor: palette.blue,
						borderRadius: 8,
						height: 44,
						justifyContent: 'center',
					}}
				>
					<Text style={{ color: '#ffffff', fontSize: 16, fontWeight: '600' }}>
						Open Plugins
					</Text>
				</Pressable>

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
			</View>
		</View>
	)
}
