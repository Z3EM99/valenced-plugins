/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The search box and its results.
 *
 * It draws its own surfaces rather than Discord's search screen, because that
 * screen only ever searches the chat it is in. One field, the two scopes he set
 * as chips, and a row per message found: the server and channel, the message
 * with the match picked out, and who sent it when. Tapping a row opens the chat
 * on that message.
 */
import { useEffect, useRef, useState } from 'react'
import {
	ActivityIndicator,
	Keyboard,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	useWindowDimensions,
	View,
} from 'react-native'
import { badgeColor, initials, snippet, splitHighlight, timeLabel } from './format'
import { jumpToMessage } from './jump'
import { log, toast } from './log'
import { capHits, keepUnblocked, mergeHits, tidy } from './results'
import type { Hit } from './results'
import { searchDms, searchServers } from './search'
import { settings, useSettings } from './store'
import { guildTargets, placeFor } from './targets'
import { metrics, palette } from './theme'

type Phase = 'idle' | 'searching' | 'done' | 'error'

/** How many results the sheet will show; the rest are counted, not drawn. */
const MAX_SHOWN = 60
/** A search starts on its own once the field has been still this long. */
const TYPING_PAUSE = 700

interface Where {
	place: string
	channel: string
}

/** A result row: where it was said, what was said, and by whom. */
function Row({
	hit,
	where,
	query,
	onPress,
}: {
	hit: Hit
	where: Where
	query: string
	onPress: () => void
}) {
	const pieces = splitHighlight(snippet(hit.content, query), query)
	const badge = hit.guildId ?? hit.channelId
	const label = where.place === 'DM' || where.place === 'Group DM' ? where.channel : where.place

	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [styles.row, pressed && styles.pressed]}
		>
			<View style={[styles.badge, { backgroundColor: badgeColor(badge) }]}>
				<Text style={styles.badgeText}>{initials(label)}</Text>
			</View>
			<View style={styles.body}>
				<Text style={styles.meta} numberOfLines={1}>
					{where.place}
					<Text style={styles.sep}> · </Text>
					<Text style={styles.channel}>{where.channel}</Text>
				</Text>
				<Text style={styles.text} numberOfLines={2}>
					{pieces.map((piece, index) =>
						piece.hit ? (
							<Text key={index} style={styles.match}>
								{piece.text}
							</Text>
						) : (
							piece.text
						),
					)}
				</Text>
				<Text style={styles.sub} numberOfLines={1}>
					{hit.author} · {timeLabel(hit.at)}
				</Text>
			</View>
		</Pressable>
	)
}

export function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
	const current = useSettings()
	const { height } = useWindowDimensions()

	const [query, setQuery] = useState('')
	const [hits, setHits] = useState<Hit[]>([])
	const [phase, setPhase] = useState<Phase>('idle')
	const [note, setNote] = useState<string | null>(null)
	const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
	/** How much of the screen the keyboard covers, so the sheet sits above it. */
	const [keyboard, setKeyboard] = useState(0)

	/** Which search the screen belongs to: a late answer to an old one is dropped. */
	const runId = useRef(0)
	/** The batch's own results, kept apart so the count line can be honest. */
	const serverHits = useRef<Hit[]>([])
	const dmHits = useRef<Hit[]>([])
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
	/** The two labels per chat, read once rather than on every keystroke. */
	const places = useRef(new Map<string, Where>())

	// The sheet is a dialog of its own, so the window behind it does not shrink
	// when the keyboard opens: the keyboard would simply cover the results. Its
	// height is read here and the sheet is lifted by exactly that much.
	useEffect(() => {
		const show = Keyboard.addListener('keyboardDidShow', event => {
			setKeyboard(event?.endCoordinates?.height ?? 0)
		})
		const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0))
		return () => {
			show.remove()
			hide.remove()
		}
	}, [])

	useEffect(() => {
		if (!open) return
		runId.current++
		setQuery('')
		setHits([])
		setPhase('idle')
		setNote(null)
		setProgress(null)
		serverHits.current = []
		dmHits.current = []
	}, [open])

	function where(hit: Hit): Where {
		const key = `${hit.guildId ?? ''}|${hit.channelId}`
		const known = places.current.get(key)
		if (known) return known
		const found = placeFor(hit.guildId, hit.channelId)
		places.current.set(key, found)
		return found
	}

	function publish(): void {
		setHits(capHits(tidy([...dmHits.current, ...serverHits.current]), MAX_SHOWN))
	}

	async function run(text: string): Promise<void> {
		const wanted = text.trim()
		if (wanted.length < 2) {
			setHits([])
			setPhase('idle')
			return
		}

		const scopes = settings()
		if (!scopes.servers && !scopes.dms) {
			setHits([])
			setPhase('idle')
			setNote('Turn on Servers or DMs in the plugin’s settings.')
			return
		}

		const id = ++runId.current
		serverHits.current = []
		dmHits.current = []
		setHits([])
		setNote(null)
		setProgress(null)
		setPhase('searching')
		// The words he typed never reach the log, and neither does a message.
		const where = `${scopes.servers ? 'servers' : ''}${
			scopes.servers && scopes.dms ? ' and ' : ''
		}${scopes.dms ? 'DMs' : ''}`
		log(`search started: ${where}`)

		try {
			if (scopes.dms) {
				const dms = await searchDms(wanted, scopes.blockedDms)
				if (id !== runId.current) return
				dmHits.current = keepUnblocked(dms.hits, scopes.blockedDms)
				publish()
				if (!dms.ok) log('DMs: nothing came back')
			}

			if (scopes.servers) {
				const left = new Set(scopes.blockedServers)
				const targets = guildTargets().filter(guild => !left.has(guild.id))
				if (targets.length === 0) {
					log('servers: none to ask')
				} else {
					const outcome = await searchServers(
						targets,
						wanted,
						(done, total, batch) => {
							if (id !== runId.current) return
							serverHits.current = batch
							setProgress({ done, total })
							publish()
						},
						() => id !== runId.current,
					)
					if (id !== runId.current) return
					serverHits.current = outcome.hits
					publish()
					if (outcome.failed > 0) {
						log(`servers: ${outcome.failed} of ${outcome.total} did not answer`)
					}
					if (outcome.stopped) setNote('Stopped early; these are the answers so far.')
					if (outcome.failed === outcome.total && outcome.total > 0) {
						setPhase('error')
						setNote('Discord refused the search in every server.')
						return
					}
				}
			}

			if (id !== runId.current) return
			setPhase('done')
		} catch (error) {
			if (id !== runId.current) return
			const message = (error as { message?: string })?.message ?? 'Search failed.'
			log(`search failed: ${message}`)
			setPhase('error')
			setNote(message)
		}
	}

	// Typing starts a search on its own, so he does not have to find a key for it.
	useEffect(() => {
		if (!open) return
		if (timer.current) clearTimeout(timer.current)
		const wanted = query.trim()
		if (wanted.length < 2) {
			runId.current++
			setHits([])
			setPhase('idle')
			setNote(null)
			setProgress(null)
			return
		}
		timer.current = setTimeout(() => void run(query), TYPING_PAUSE)
		return () => {
			if (timer.current) clearTimeout(timer.current)
		}
	}, [query, open])

	function openHit(hit: Hit): void {
		const jump = jumpToMessage(hit.channelId, hit.guildId, hit.id)
		log(`opened ${hit.id} with ${jump.how}`)
		if (jump.ok) {
			onClose()
			return
		}
		toast('The chat did not open. Try the result again.')
	}

	const chats = new Set(hits.map(hit => hit.channelId)).size
	const bothOff = !current.servers && !current.dms
	// The room the sheet has: the screen less whatever the keyboard covers.
	const available = Math.max(240, height - keyboard)
	const listHeight = Math.max(120, Math.round(available * metrics.share) - 200)

	let status: string | null = null
	if (note) status = note
	else if (phase === 'searching') {
		if (progress && progress.total > 0) {
			status = `Searching ${progress.done} of ${progress.total} servers · ${hits.length} results`
		} else {
			status = hits.length > 0 ? `Searching · ${hits.length} results` : 'Searching'
		}
	} else if (phase === 'done') {
		status =
			hits.length === 0
				? 'No messages found.'
				: `${hits.length}${hits.length >= MAX_SHOWN ? '+' : ''} results in ${chats} chat${
						chats === 1 ? '' : 's'
					}`
	}

	return (
		<Modal
			visible={open}
			transparent
			animationType="fade"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			<View style={[styles.root, keyboard > 0 ? { paddingBottom: keyboard } : null]}>
				<Pressable style={styles.backdrop} onPress={onClose} />

				<View style={[styles.sheet, { maxHeight: available - 12 }]}>
					<View style={styles.handle} />

					<View style={styles.head}>
						<Text style={styles.eyebrow}>SEARCH EVERYWHERE</Text>
						<Pressable onPress={onClose} hitSlop={14} style={styles.close}>
							<Text style={styles.closeGlyph}>✕</Text>
						</Pressable>
					</View>

					<View style={styles.field}>
						<Text style={styles.fieldGlyph}>⌕</Text>
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder="Search every chat"
							placeholderTextColor={palette.muted}
							style={styles.input}
							autoFocus
							autoCorrect={false}
							returnKeyType="search"
							onSubmitEditing={() => {
								if (timer.current) clearTimeout(timer.current)
								void run(query)
							}}
							selectionColor={palette.accent}
						/>
						{query.length > 0 ? (
							<Pressable
								onPress={() => {
									setQuery('')
									setHits([])
									setPhase('idle')
									setNote(null)
								}}
								hitSlop={10}
								style={styles.clear}
							>
								<Text style={styles.clearGlyph}>✕</Text>
							</Pressable>
						) : null}
					</View>

					<View style={styles.chips}>
						<View style={[styles.chip, current.servers ? styles.chipOn : styles.chipOff]}>
							<View style={[styles.dot, current.servers ? styles.dotOn : styles.dotOff]} />
							<Text style={[styles.chipText, !current.servers && styles.chipTextOff]}>
								Servers
							</Text>
						</View>
						<View style={[styles.chip, current.dms ? styles.chipOn : styles.chipOff]}>
							<View style={[styles.dot, current.dms ? styles.dotOn : styles.dotOff]} />
							<Text style={[styles.chipText, !current.dms && styles.chipTextOff]}>DMs</Text>
						</View>
					</View>

					{status ? (
						<View style={styles.statusRow}>
							{phase === 'searching' && !note ? (
								<ActivityIndicator size="small" color={palette.accent} />
							) : null}
							<Text
								style={[
									styles.status,
									phase === 'error' && styles.statusBad,
									note && phase !== 'error' ? styles.statusNote : null,
								]}
								numberOfLines={2}
							>
								{status}
							</Text>
						</View>
					) : null}

					<ScrollView
						style={{ maxHeight: listHeight, flexShrink: 1 }}
						contentContainerStyle={styles.list}
						keyboardShouldPersistTaps="handled"
						keyboardDismissMode="on-drag"
					>
						{phase === 'idle' && !bothOff && query.trim().length < 2 ? (
							<Text style={styles.hint}>Type at least two letters.</Text>
						) : null}
						{hits.map(hit => (
							<Row
								key={`${hit.channelId}:${hit.id}`}
								hit={hit}
								where={where(hit)}
								query={query}
								onPress={() => openHit(hit)}
							/>
						))}
					</ScrollView>
				</View>
			</View>
		</Modal>
	)
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		justifyContent: 'flex-end',
	},
	backdrop: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		backgroundColor: palette.backdrop,
	},
	sheet: {
		// Above the backdrop: a positioned sibling would otherwise paint over it.
		zIndex: 1,
		overflow: 'hidden',
		backgroundColor: palette.sheet,
		borderTopLeftRadius: metrics.radius,
		borderTopRightRadius: metrics.radius,
		borderTopWidth: 1,
		borderColor: palette.lineSoft,
		paddingHorizontal: metrics.pad,
		paddingTop: 8,
		paddingBottom: 20,
	},
	handle: {
		alignSelf: 'center',
		width: 38,
		height: 4,
		borderRadius: 2,
		backgroundColor: palette.off,
		marginBottom: 10,
	},
	head: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	eyebrow: {
		flex: 1,
		color: palette.muted,
		fontSize: 11,
		letterSpacing: 1.6,
		fontWeight: '600',
	},
	close: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
	},
	closeGlyph: {
		color: palette.dim,
		fontSize: 14,
		fontWeight: '600',
	},
	field: {
		marginTop: 10,
		height: 46,
		borderRadius: 14,
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 12,
	},
	fieldGlyph: {
		color: palette.muted,
		fontSize: 20,
		marginRight: 8,
		marginTop: -2,
	},
	input: {
		flex: 1,
		color: palette.strong,
		fontSize: 15,
		padding: 0,
	},
	clear: {
		width: 18,
		height: 18,
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: palette.off,
		marginLeft: 8,
	},
	clearGlyph: {
		color: palette.dim,
		fontSize: 9,
		fontWeight: '700',
	},
	chips: {
		flexDirection: 'row',
		marginTop: 10,
	},
	chip: {
		height: 28,
		paddingHorizontal: 12,
		borderRadius: 999,
		flexDirection: 'row',
		alignItems: 'center',
		marginRight: 8,
	},
	chipOn: {
		backgroundColor: '#1d1d25',
		borderWidth: 1,
		borderColor: '#2e2e38',
	},
	chipOff: {
		backgroundColor: 'transparent',
		borderWidth: 1,
		borderColor: palette.line,
	},
	chipText: {
		color: palette.text,
		fontSize: 12,
		fontWeight: '600',
	},
	chipTextOff: {
		color: '#6f7077',
	},
	dot: {
		width: 6,
		height: 6,
		borderRadius: 3,
		marginRight: 7,
	},
	dotOn: {
		backgroundColor: palette.accent,
	},
	dotOff: {
		backgroundColor: '#3a3a44',
	},
	statusRow: {
		marginTop: 12,
		flexDirection: 'row',
		alignItems: 'center',
	},
	status: {
		color: palette.muted,
		fontSize: 12,
		marginLeft: 6,
		flexShrink: 1,
	},
	statusNote: {
		color: palette.dim,
	},
	statusBad: {
		color: palette.bad,
	},
	list: {
		paddingTop: 10,
		paddingBottom: 4,
	},
	hint: {
		color: palette.muted,
		fontSize: 13,
		paddingVertical: 18,
		textAlign: 'center',
	},
	row: {
		backgroundColor: palette.cardSoft,
		borderRadius: 14,
		borderWidth: 1,
		borderColor: '#17171d',
		padding: 11,
		flexDirection: 'row',
		marginBottom: 8,
	},
	pressed: {
		opacity: 0.65,
	},
	badge: {
		width: 34,
		height: 34,
		borderRadius: 17,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 10,
	},
	badgeText: {
		color: '#ffffff',
		fontSize: 12.5,
		fontWeight: '700',
	},
	body: {
		flex: 1,
	},
	meta: {
		color: palette.muted,
		fontSize: 11.5,
	},
	sep: {
		color: '#4a4a55',
	},
	channel: {
		color: palette.dim,
	},
	text: {
		color: palette.text,
		fontSize: 14,
		lineHeight: 19,
		marginTop: 3,
	},
	match: {
		color: palette.accent,
		fontWeight: '700',
	},
	sub: {
		color: '#6f7077',
		fontSize: 11,
		marginTop: 4,
	},
})
