/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The page: six tabs over one feed, the line count and the two buttons that
 * matter at the bottom, and the Live pill that stops capture without closing
 * anything. Every control here does something: a tab switches the feed, a chip
 * narrows it, the pill pauses capture, Clear empties the buffer and Copy log
 * copies the lines that are on the screen.
 *
 * It is drawn with plain views rather than Discord's rows because the feed is
 * monospace data, not settings.
 */

import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { clear, droppedCount, LIMIT, list, subscribe } from './buffer'
import { clock, describe, isLive, setLive, subscribeLive } from './capture'
import { palette, toneFor } from './palette'
import { getPicked, isArmed, subscribePicker, toggleArm } from './picker'
import { runCommand } from './run'
import { toast } from './log'
import type { Entry } from './buffer'

type Any = Record<string, any>

function react(): Any {
	try {
		return ((valenced as unknown as Any)?.react?.React ?? {}) as Any
	} catch {
		return {}
	}
}

function rn(): Any {
	try {
		return ((valenced as unknown as Any)?.react?.ReactNative ?? {}) as Any
	} catch {
		return {}
	}
}

function h(type: Any, props?: Any, ...children: Any[]): Any {
	const R = react()
	return R.createElement(type, props ?? null, ...children)
}

/** Redraws when one of the stores changes. */
function useTick(subscribeTo: (listener: () => void) => () => void): number {
	const R = react()
	const [tick, setTick] = R.useState(0)
	R.useEffect(() => {
		let alive = true
		const unsubscribe = subscribeTo(() => {
			if (alive) setTick((value: number) => value + 1)
		})
		return () => {
			alive = false
			try {
				unsubscribe()
			} catch {}
		}
	}, [])
	return tick
}

/** The most rows drawn at once. The buffer holds more; the page shows the newest. */
const RENDER_CAP = 250

const TABS: Array<{ key: string; label: string }> = [
	{ key: 'log', label: 'Logs' },
	{ key: 'error', label: 'Errors' },
	{ key: 'event', label: 'Events' },
	{ key: 'net', label: 'Network' },
	{ key: 'react', label: 'React' },
	{ key: 'cmd', label: 'Command' },
]

/** A read-only snippet that proves the box works: nothing is sent anywhere. */
const EXAMPLE = [
	'const req = webpackChunkdiscord_app.push([[Date()], 0, r => r])',
	'const loaded = Object.keys(req.c).length',
	'const me = getStore("UserStore")?.getCurrentUser?.()',
	'const line = `${loaded} modules loaded, signed in as ${me?.username ?? "unknown"}`',
	'line',
].join('\n')

const CHIPS: Array<{ key: string; label: string }> = [
	{ key: 'all', label: 'All' },
	{ key: 'warn', label: 'Warn' },
	{ key: 'error', label: 'Error' },
]

function isErrorEntry(entry: Entry): boolean {
	return entry.kind === 'error' || (entry.kind === 'log' && entry.level === 'error')
}

function countsOf(entries: Entry[]): Record<string, number> {
	const counts: Record<string, number> = { log: 0, error: 0, event: 0, net: 0, react: 0, cmd: 0 }
	for (const entry of entries) {
		if (entry.kind === 'log') counts.log++
		if (isErrorEntry(entry)) counts.error++
		if (entry.kind === 'event') counts.event++
		if (entry.kind === 'net') counts.net++
		if (entry.kind === 'react') counts.react++
		if (entry.kind === 'cmd') counts.cmd++
	}
	return counts
}

function matches(entry: Entry, needle: string): boolean {
	if (!needle) return true
	const haystack = `${entry.text} ${entry.detail ?? ''} ${entry.level}`.toLowerCase()
	return haystack.includes(needle)
}

function visibleEntries(tab: string, entries: Entry[], needle: string, chip: string): Entry[] {
	const filtered = entries.filter(entry => {
		if (tab === 'log') {
			if (entry.kind !== 'log') return false
			if (chip === 'warn' && entry.level !== 'warn') return false
			if (chip === 'error' && entry.level !== 'error') return false
		} else if (tab === 'error') {
			if (!isErrorEntry(entry)) return false
		} else if (tab === 'event') {
			if (entry.kind !== 'event') return false
		} else if (tab === 'net') {
			if (entry.kind !== 'net') return false
		} else if (tab === 'cmd') {
			if (entry.kind !== 'cmd') return false
		} else if (tab === 'react') {
			if (entry.kind !== 'react') return false
		}
		return matches(entry, needle)
	})
	return filtered
}

/** The pill in the header: capture on, or paused. */
export function LivePill(): Any {
	const R = react()
	const { Pressable, Text, View } = rn()
	useTick(subscribeLive)
	const live = isLive()

	return h(
		Pressable,
		{
			onPress: () => {
				try {
					setLive(!isLive())
				} catch {}
			},
			hitSlop: 10,
			accessibilityRole: 'button',
			accessibilityLabel: live ? 'Pause capture' : 'Resume capture',
			style: {
				alignItems: 'center',
				backgroundColor: live ? 'rgba(61, 220, 132, 0.14)' : palette.off,
				borderColor: live ? palette.good : palette.line,
				borderRadius: 12,
				borderWidth: 1,
				flexDirection: 'row',
				marginRight: 10,
				paddingHorizontal: 9,
				paddingVertical: 4,
			},
		},
		h(View, {
			style: {
				backgroundColor: live ? palette.good : palette.muted,
				borderRadius: 3,
				height: 6,
				marginRight: 6,
				width: 6,
			},
		}),
		h(
			Text,
			{ style: { color: live ? palette.good : palette.dim, fontSize: 11, fontWeight: '700' } },
			live ? 'Live' : 'Paused',
		),
	)
}

function TabBar({ tab, counts, onPick }: { tab: string; counts: Record<string, number>; onPick: (key: string) => void }): Any {
	const R = react()
	const { Pressable, ScrollView, Text, View } = rn()
	const [overflow, setOverflow] = R.useState(false)
	const [width, setWidth] = R.useState(0)

	return h(
		View,
		{ style: { backgroundColor: palette.cardSoft, borderBottomColor: palette.line, borderBottomWidth: 1 } },
		h(
			ScrollView,
			{
				horizontal: true,
				showsHorizontalScrollIndicator: false,
				onLayout: (event: Any) => {
					try {
						setWidth(Number(event?.nativeEvent?.layout?.width) || 0)
					} catch {}
				},
				onContentSizeChange: (content: number) => {
					try {
						setOverflow(width > 0 && Number(content) > width + 2)
					} catch {}
				},
				contentContainerStyle: { flexGrow: 1 },
			},
			...TABS.map(item => {
				const active = item.key === tab
				return h(
					Pressable,
					{
						key: item.key,
						onPress: () => onPick(item.key),
						accessibilityRole: 'tab',
						accessibilityState: { selected: active },
						accessibilityLabel: `${item.label}, ${counts[item.key] ?? 0}`,
						style: {
							alignItems: 'center',
							borderBottomColor: active ? palette.accent : 'transparent',
							borderBottomWidth: 2,
							flexGrow: 1,
							flexShrink: 0,
							minWidth: 58,
							paddingBottom: 6,
							paddingHorizontal: 6,
							paddingTop: 9,
						},
					},
					h(
						Text,
						{
							numberOfLines: 1,
							allowFontScaling: false,
							style: {
								color: active ? palette.strong : palette.dim,
								fontSize: 10.5,
								fontWeight: active ? '700' : '600',
							},
						},
						item.label,
					),
					h(
						Text,
						{
							numberOfLines: 1,
							allowFontScaling: false,
							style: {
								color: active ? palette.accent : palette.muted,
								fontSize: 10,
								fontVariant: ['tabular-nums'],
								marginTop: 1,
							},
						},
						String(counts[item.key] ?? 0),
					),
				)
			}),
		),
		// On a narrow screen the row can still run past the edge: say so instead
		// of leaving a tab looking absent.
		overflow
			? h(
					View,
					{
						pointerEvents: 'none',
						style: {
							alignItems: 'center',
							backgroundColor: palette.cardSoft,
							bottom: 0,
							justifyContent: 'center',
							opacity: 0.92,
							paddingLeft: 4,
							position: 'absolute',
							right: 0,
							top: 0,
							width: 20,
						},
					},
					h(Text, { style: { color: palette.dim, fontSize: 12 } }, '›'),
				)
			: null,
	)
}

function FeedRow({ entry }: { entry: Entry }): Any {
	const { Text, View } = rn()
	const tone = toneFor(entry.kind === 'log' ? entry.level : entry.kind)

	return h(
		View,
		{
			style: {
				borderBottomColor: palette.lineSoft,
				borderBottomWidth: 1,
				paddingHorizontal: 10,
				paddingVertical: 5,
			},
		},
		h(
			View,
			{ style: { alignItems: 'center', flexDirection: 'row', marginBottom: 2 } },
			h(
				Text,
				{ style: { color: palette.muted, fontSize: 10, fontFamily: 'monospace', marginRight: 7 } },
				clock(entry.at),
			),
			h(
				Text,
				{
					style: {
						color: tone,
						fontSize: 9,
						fontWeight: '700',
						fontFamily: 'monospace',
						letterSpacing: 0.4,
					},
				},
				String(entry.level || entry.kind).toUpperCase(),
			),
			entry.detail
				? h(
						Text,
						{
							numberOfLines: 1,
							style: { color: palette.muted, flexShrink: 1, fontSize: 10, fontFamily: 'monospace', marginLeft: 7 },
						},
						entry.detail,
					)
				: null,
		),
		h(
			Text,
			{
				selectable: true,
				style: { color: palette.text, fontSize: 12, fontFamily: 'monospace', lineHeight: 16 },
			},
			entry.text,
		),
		entry.stack
			? h(
					Text,
					{
						selectable: true,
						style: {
							color: palette.bad,
							fontSize: 10,
							fontFamily: 'monospace',
							lineHeight: 14,
							marginTop: 3,
							opacity: 0.85,
						},
					},
					entry.stack,
				)
			: null,
	)
}

/** One labelled block inside an opened request. */
function Detail({ title, lines }: { title: string; lines: string[] }): Any {
	const { Text, View } = rn()
	return h(
		View,
		{ style: { marginTop: 8 } },
		h(
			Text,
			{ style: { color: palette.muted, fontSize: 9, fontWeight: '700', letterSpacing: 0.6, marginBottom: 3 } },
			title,
		),
		lines.length === 0
			? h(Text, { style: { color: palette.muted, fontSize: 10, fontFamily: 'monospace' } }, 'none')
			: lines.map((line, index) =>
					h(
						Text,
						{
							key: `${title}-${index}`,
							selectable: true,
							style: { color: palette.text, fontSize: 10, fontFamily: 'monospace', lineHeight: 14 },
						},
						line,
					),
				),
	)
}

function headerLines(pairs?: Array<[string, string]>): string[] {
	try {
		if (!pairs || pairs.length === 0) return []
		return pairs.map(([name, value]) => `${name}: ${value}`)
	} catch {
		return []
	}
}

/** A request row that opens in place: headers, bodies, the response. */
function NetRow({ entry, open, onToggle }: { entry: Entry; open: boolean; onToggle: () => void }): Any {
	const { Pressable, Text, View } = rn()
	const net = entry.net
	const tone = toneFor(entry.kind === 'log' ? entry.level : entry.kind)

	return h(
		View,
		{ style: { borderBottomColor: palette.lineSoft, borderBottomWidth: 1 } },
		h(
			Pressable,
			{
				onPress: onToggle,
				accessibilityRole: 'button',
				accessibilityState: { expanded: open },
				style: {
					alignItems: 'center',
					flexDirection: 'row',
					paddingHorizontal: 10,
					paddingVertical: 6,
				},
			},
			h(
				Text,
				{ style: { color: palette.muted, fontSize: 10, fontFamily: 'monospace', marginRight: 6, width: 10 } },
				open ? '▾' : '▸',
			),
			h(
				Text,
				{ style: { color: palette.muted, fontSize: 10, fontFamily: 'monospace', marginRight: 7 } },
				clock(entry.at),
			),
			h(
				Text,
				{
					numberOfLines: 1,
					style: { color: palette.text, flexShrink: 1, fontSize: 11, fontFamily: 'monospace' },
				},
				entry.text,
			),
			h(
				Text,
				{ style: { color: tone, fontSize: 10, fontFamily: 'monospace', marginLeft: 7 } },
				entry.detail ?? '',
			),
		),
		open && !net
			? h(
					View,
					{ style: { backgroundColor: palette.cardSoft, paddingBottom: 10, paddingHorizontal: 12 } },
					h(
						Text,
						{ style: { color: palette.dim, fontSize: 11, fontFamily: 'monospace', marginTop: 6 } },
						'Request details are off.',
					),
					h(
						Text,
						{ style: { color: palette.muted, fontSize: 11, fontFamily: 'monospace', marginTop: 4 } },
						'Turn on Capture request details in Console settings to keep headers, bodies and responses.',
					),
				)
			: open && net
			? h(
					View,
					{ style: { backgroundColor: palette.cardSoft, paddingBottom: 10, paddingHorizontal: 12 } },
					h(
						Text,
						{ style: { color: palette.dim, fontSize: 10, fontFamily: 'monospace', marginTop: 2 } },
						`${net.method ?? ''} ${net.url ?? ''}`,
					),
					h(Detail, { title: 'REQUEST HEADERS', lines: headerLines(net.requestHeaders) }),
					h(Detail, { title: 'REQUEST BODY', lines: net.requestBody ? [net.requestBody] : [] }),
					h(Detail, {
						title: 'RESPONSE',
						lines: [
							`${net.status ?? '?'}${net.statusText ? ` ${net.statusText}` : ''}${net.ms === undefined ? '' : ` · ${net.ms} ms`}`,
						],
					}),
					h(Detail, { title: 'RESPONSE HEADERS', lines: headerLines(net.responseHeaders) }),
					h(Detail, { title: 'RESPONSE BODY', lines: net.responseBody ? [net.responseBody] : [] }),
				)
			: null,
	)
}

function FilterField({ value, onChange }: { value: string; onChange: (next: string) => void }): Any {
	const { TextInput, View } = rn()

	return h(
		View,
		{
			style: {
				backgroundColor: palette.card,
				borderColor: palette.line,
				borderRadius: 8,
				borderWidth: 1,
				marginHorizontal: 10,
				marginVertical: 8,
			},
		},
		h(TextInput, {
			value,
			onChangeText: onChange,
			placeholder: 'Filter',
			placeholderTextColor: palette.muted,
			autoCapitalize: 'none',
			autoCorrect: false,
			style: {
				color: palette.text,
				fontFamily: 'monospace',
				fontSize: 12,
				paddingHorizontal: 10,
				paddingVertical: 7,
			},
		}),
	)
}

function Chips({ chip, onPick }: { chip: string; onPick: (key: string) => void }): Any {
	const { Pressable, Text, View } = rn()

	return h(
		View,
		{ style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8, marginHorizontal: 10 } },
		...CHIPS.map(item => {
			const active = item.key === chip
			return h(
				Pressable,
				{
					key: item.key,
					onPress: () => onPick(item.key),
					accessibilityRole: 'button',
					accessibilityState: { selected: active },
					style: {
						backgroundColor: active ? 'rgba(240, 74, 74, 0.16)' : palette.card,
						borderColor: active ? palette.accent : palette.line,
						borderRadius: 12,
						borderWidth: 1,
						marginBottom: 4,
						marginRight: 8,
						paddingHorizontal: 11,
						paddingVertical: 4,
					},
				},
				h(
					Text,
					{ style: { color: active ? palette.accent : palette.dim, fontSize: 11, fontWeight: '600' } },
					item.label,
				),
			)
		}),
	)
}

function Empty({ text }: { text: string }): Any {
	const { Text, View } = rn()
	return h(
		View,
		{ style: { alignItems: 'center', paddingHorizontal: 20, paddingVertical: 28 } },
		h(
			Text,
			{ style: { color: palette.muted, fontSize: 12, textAlign: 'center' } },
			text,
		),
	)
}

function ReactTab(): Any {
	const { Pressable, Text, View } = rn()
	useTick(subscribePicker)
	const armed = isArmed()
	const picked = getPicked()

	const rows: Any[] = [
		h(
			Pressable,
			{
				key: 'pick',
				onPress: () => {
					try {
						toggleArm()
						toast(armed ? 'Picking off' : 'Go back and tap a component')
					} catch {}
				},
				accessibilityRole: 'button',
				style: {
					alignItems: 'center',
					backgroundColor: armed ? 'rgba(240, 74, 74, 0.16)' : palette.card,
					borderColor: armed ? palette.accent : palette.line,
					borderRadius: 10,
					borderWidth: 1,
					flexDirection: 'row',
					justifyContent: 'space-between',
					marginHorizontal: 10,
					marginVertical: 8,
					paddingHorizontal: 12,
					paddingVertical: 10,
				},
			},
			h(
				Text,
				{
					numberOfLines: 1,
					style: { color: palette.strong, flexShrink: 1, fontSize: 13, fontWeight: '600', marginRight: 8 },
				},
				armed ? 'Picking: tap a component' : 'Pick a component',
			),
			h(
				Text,
				{ numberOfLines: 1, style: { color: armed ? palette.accent : palette.muted, flexShrink: 0, fontSize: 11 } },
				armed ? 'Armed' : 'Off',
			),
		),
	]

	if (armed) {
		rows.push(
			h(
				View,
				{ key: 'hint', style: { marginBottom: 8, marginHorizontal: 12 } },
				h(
					Text,
					{ style: { color: palette.dim, fontSize: 11, lineHeight: 15 } },
					'Go back to the app and tap anything, then open Console again.',
				),
			),
		)
	}

	if (!picked) {
		rows.push(h(Empty, { key: 'empty', text: 'No component picked yet.' }))
		return h(View, { style: { flex: 1 } }, ...rows)
	}

	rows.push(
		h(
			View,
			{ key: 'name', style: { marginBottom: 6, marginHorizontal: 12 } },
			h(
				Text,
				{ style: { color: palette.strong, fontSize: 14, fontWeight: '700', fontFamily: 'monospace' } },
				picked.name,
			),
			picked.note
				? h(
						Text,
						{ style: { color: palette.muted, fontSize: 11, marginTop: 2 } },
						picked.note,
					)
				: null,
		),
	)

	if (picked.props.length > 0) {
		rows.push(
			h(
				Text,
				{ key: 'props-title', style: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.5, marginBottom: 4, marginHorizontal: 12 } },
				'PROPS',
			),
		)
		for (const [key, value] of picked.props) {
			rows.push(
				h(
					View,
					{ key: `prop-${key}`, style: { borderBottomColor: palette.lineSoft, borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 4 } },
					h(Text, { style: { color: palette.info, fontSize: 11, fontFamily: 'monospace' } }, key),
					h(Text, { style: { color: palette.text, fontSize: 11, fontFamily: 'monospace' } }, value),
				),
			)
		}
	}

	if (picked.hooks.length > 0) {
		rows.push(
			h(
				Text,
				{ key: 'hooks-title', style: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.5, marginBottom: 4, marginHorizontal: 12, marginTop: 10 } },
				'HOOKS',
			),
		)
		picked.hooks.forEach((value, index) => {
			rows.push(
				h(
					View,
					{ key: `hook-${index}`, style: { borderBottomColor: palette.lineSoft, borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 4 } },
					h(Text, { style: { color: palette.info, fontSize: 11, fontFamily: 'monospace' } }, `#${index + 1}`),
					h(Text, { style: { color: palette.text, fontSize: 11, fontFamily: 'monospace' } }, value),
				),
			)
		})
	}

	return h(View, { style: { flex: 1 } }, ...rows)
}

function CommandTab(): Any {
	const R = react()
	const { Pressable, ScrollView, Text, TextInput, View } = rn()
	useTick(subscribe)
	const [draft, setDraft] = R.useState('')
	const [busy, setBusy] = R.useState(false)
	const entries = list().filter(entry => entry.kind === 'cmd')

	const run = async () => {
		if (busy) return
		const source = String(draft ?? '')
		try {
			setBusy(true)
			await runCommand(source)
		} catch (error) {
			toast(describe(error))
		} finally {
			try {
				setBusy(false)
			} catch {}
		}
	}

	return h(
		View,
		{ style: { flex: 1 } },
		h(
			View,
			{
				style: {
					backgroundColor: palette.card,
					borderColor: palette.line,
					borderRadius: 10,
					borderWidth: 1,
					marginHorizontal: 10,
					marginTop: 10,
				},
			},
			h(TextInput, {
				value: draft,
				onChangeText: setDraft,
				placeholder: 'valenced.discord.flux.Stores.UserStore?.getUser?.("0")',
				placeholderTextColor: palette.muted,
				multiline: true,
				autoCapitalize: 'none',
				autoCorrect: false,
				spellCheck: false,
				style: {
					color: palette.text,
					fontFamily: 'monospace',
					fontSize: 12,
					maxHeight: 120,
					minHeight: 58,
					paddingHorizontal: 10,
					paddingVertical: 8,
				},
			}),
		),
		h(
			View,
			{ style: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 10, marginTop: 8 } },
			h(
				Pressable,
				{
					onPress: () => {
						try {
							setDraft(EXAMPLE)
						} catch {}
					},
					accessibilityRole: 'button',
					accessibilityLabel: 'Insert example',
					style: {
						backgroundColor: palette.card,
						borderColor: palette.line,
						borderRadius: 8,
						borderWidth: 1,
						flexShrink: 1,
						paddingHorizontal: 12,
						paddingVertical: 8,
					},
				},
				h(
					Text,
					{ numberOfLines: 1, style: { color: palette.dim, fontSize: 12, fontWeight: '600' } },
					'Insert example',
				),
			),
			h(
				Pressable,
				{
					onPress: run,
					accessibilityRole: 'button',
					accessibilityLabel: 'Run',
					style: {
						backgroundColor: busy ? palette.off : palette.accent,
						borderRadius: 8,
						paddingHorizontal: 18,
						paddingVertical: 8,
					},
				},
				h(
					Text,
					{ style: { color: palette.onAccent, fontSize: 12, fontWeight: '700' } },
					busy ? 'Running' : 'Run',
				),
			),
		),
		h(
			ScrollView,
			{ style: { flex: 1, marginTop: 8 } },
			entries.length === 0
				? h(Empty, { text: 'Nothing run yet.' })
				: entries.map(entry => h(FeedRow, { key: entry.id, entry })),
		),
	)
}

function ConsoleBody(props: Any): Any {
	const R = react()
	const { Pressable, ScrollView, Text, View } = rn()
	const [tab, setTab] = R.useState('log')
	const [filter, setFilter] = R.useState('')
	const [chip, setChip] = R.useState('all')
	const [openNet, setOpenNet] = R.useState(0)

	useTick(subscribe)
	useTick(subscribeLive)

	const entries = list()
	const counts = countsOf(entries)
	const needle = filter.trim().toLowerCase()
	const all = visibleEntries(tab, entries, needle, chip)
	// Drawing every one of five hundred rows costs more than the page is worth;
	// the newest are the ones that matter, and the count below says what is held.
	const visible = all.length > RENDER_CAP ? all.slice(all.length - RENDER_CAP) : all
	const dropped = droppedCount()
	const live = isLive()


	// The pill lives in the page's own header, next to the back arrow, so it is
	// reachable from every tab.
	const hasHeader = typeof props?.navigation?.setOptions === 'function'
	R.useEffect(() => {
		try {
			if (!hasHeader) return
			props.navigation.setOptions({
				title: 'Console',
				headerRight: () => h(LivePill, {}),
			})
		} catch {}
	}, [])

	const copyVisible = () => {
		try {
			const text = visible
				.map(entry => {
					const head = `${clock(entry.at)} ${String(entry.level || entry.kind).toUpperCase()} ${entry.text}`
					const detail = entry.detail ? ` · ${entry.detail}` : ''
					const stack = entry.stack ? `\n${entry.stack}` : ''
					return `${head}${detail}${stack}`
				})
				.join('\n')
			if (!text) {
				toast('Nothing to copy')
				return
			}
			;(Clipboard as unknown as { setString(value: string): void }).setString(text)
			toast('Log copied')
		} catch (error) {
			toast(`Could not copy: ${describe(error)}`)
		}
	}

	return h(
		View,
		{ style: { backgroundColor: palette.sheet, flex: 1 } },
		hasHeader
			? null
			: h(
					View,
					{ style: { alignItems: 'flex-end', backgroundColor: palette.cardSoft, paddingHorizontal: 10, paddingVertical: 6 } },
					h(LivePill, {}),
				),
		h(TabBar, {
			tab,
			counts,
			onPick: (key: string) => setTab(key),
		}),
		dropped > 0
			? h(
					View,
					{ style: { backgroundColor: 'rgba(240, 164, 74, 0.12)', paddingHorizontal: 12, paddingVertical: 5 } },
					h(
						Text,
						{ style: { color: palette.warn, fontSize: 10, fontFamily: 'monospace' } },
						`buffer full ${LIMIT}/${LIMIT}, oldest dropped · ${dropped} gone`,
					),
				)
			: null,
		tab === 'react'
			? h(ScrollView, { style: { flex: 1 } }, h(ReactTab, {}))
			: tab === 'cmd'
				? h(CommandTab, {})
				: h(
						View,
						{ style: { flex: 1 } },
						h(FilterField, { value: filter, onChange: setFilter }),
						tab === 'log' ? h(Chips, { chip, onPick: setChip }) : null,
						h(
							ScrollView,
							{ style: { flex: 1 } },
							visible.length === 0
								? h(Empty, {
										text:
											tab === 'error'
												? 'No errors captured.'
												: tab === 'event'
													? 'No events captured.'
													: tab === 'net'
														? 'No requests captured.'
														: 'Nothing captured yet.',
									})
								: visible.map(entry =>
										tab === 'net'
											? h(NetRow, {
													key: entry.id,
													entry,
													open: openNet === entry.id,
													onToggle: () => setOpenNet(openNet === entry.id ? 0 : entry.id),
												})
											: h(FeedRow, { key: entry.id, entry }),
									),
						),
					),
		h(
			View,
			{
				style: {
					alignItems: 'center',
					backgroundColor: palette.cardSoft,
					borderTopColor: palette.line,
					borderTopWidth: 1,
					flexDirection: 'row',
					paddingHorizontal: 12,
					paddingVertical: 9,
				},
			},
			h(
				Text,
				{
					numberOfLines: 1,
					allowFontScaling: false,
					style: { color: palette.muted, flexShrink: 1, fontSize: 11, fontFamily: 'monospace', marginRight: 8 },
				},
				`${visible.length}${all.length > visible.length ? ` of ${all.length}` : ''} line${visible.length === 1 ? '' : 's'}${live ? '' : ' · paused'}`,
			),
			h(View, { style: { flex: 1 } }),
			h(
				Pressable,
				{
					onPress: () => {
						try {
							clear()
							toast('Cleared')
						} catch {}
					},
					accessibilityRole: 'button',
					style: { flexShrink: 0, paddingHorizontal: 12, paddingVertical: 6 },
				},
				h(Text, { numberOfLines: 1, allowFontScaling: false, style: { color: palette.dim, fontSize: 12, fontWeight: '600' } }, 'Clear'),
			),
			h(
				Pressable,
				{
					onPress: copyVisible,
					accessibilityRole: 'button',
					style: {
						backgroundColor: palette.card,
						borderColor: palette.line,
						borderRadius: 8,
						borderWidth: 1,
						flexShrink: 0,
						marginLeft: 4,
						paddingHorizontal: 12,
						paddingVertical: 6,
					},
				},
				h(Text, { numberOfLines: 1, allowFontScaling: false, style: { color: palette.strong, fontSize: 12, fontWeight: '600' } }, 'Copy log'),
			),
		),
	)
}

/** The screen the settings row opens. */
export default function ConsoleScreen(props: Any): Any {
	const R = react()
	if (typeof R.createElement !== 'function' || typeof R.useState !== 'function') return null
	return h(ConsoleBody, props)
}
