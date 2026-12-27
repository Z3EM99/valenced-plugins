/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The AI chat: a full screen built like a DM, with the conversation kept
 * between sessions, a search over everything said, and one input bar.
 */
import { useEffect, useRef, useState } from 'react'
import {
	ActivityIndicator,
	Alert,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import { messagesAbove } from './history'
import { copyText, log, noteError, toast } from './log'
import { ask, type FailureKind } from './providers'
import { currentModel, settings } from './store'
import {
	historyFor,
	messages as storedMessages,
	newId,
	promptFor,
	save,
	type Message,
	type Quote,
} from './thread'
import { palette, metrics } from './theme'
import type { ReactElement } from 'react'

export interface Seed {
	quote?: Quote
	typed?: string
	messageId?: string | null
	channelId?: string | null
}

export interface ChatProps {
	visible: boolean
	onClose: () => void
	seed: Seed | null
}

export default function AiChat({ visible, onClose, seed }: ChatProps): ReactElement {
	const [list, setList] = useState<Message[]>([])
	const [draft, setDraft] = useState('')
	const [busy, setBusy] = useState(false)
	const [searching, setSearching] = useState(false)
	const [query, setQuery] = useState('')
	const [menuFor, setMenuFor] = useState<Message | null>(null)
	const [highlight, setHighlight] = useState<string | null>(null)

	const scrollRef = useRef<ScrollView | null>(null)
	const offsets = useRef<Record<string, number>>({})
	const jumpTo = useRef<string | null>(null)
	const started = useRef(false)

	// Opening the chat reads the thread; the sparkle brings something to ask with.
	useEffect(() => {
		if (!visible) {
			started.current = false
			return
		}
		const kept = storedMessages()
		setList(kept)
		setSearching(false)
		setQuery('')
		setMenuFor(null)
		if (started.current) return
		started.current = true
		const typed = seed?.typed?.trim() ?? ''
		const quote = seed?.quote
		if (!typed && !quote) {
			setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 60)
			return
		}
		void send(typed, quote, kept, seed?.messageId ?? null, seed?.channelId ?? null)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [visible])

	useEffect(() => {
		if (!visible) return
		const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80)
		return () => clearTimeout(timer)
	}, [list.length, visible])

	async function send(
		typed: string,
		quote: Quote | undefined,
		previous: Message[],
		messageId: string | null,
		channelId: string | null,
	) {
		const current = settings()
		const problem = keyProblem(current)
		if (problem) {
			const next = [...previous, aiMessage(problem)]
			setList(next)
			save(next)
			return
		}

		const mine: Message = {
			id: newId(),
			role: 'user',
			text: typed,
			at: Date.now(),
			quote,
		}
		const history = historyFor(previous)
		const withMine = [...previous, mine]
		setList(withMine)
		save(withMine)
		setBusy(true)

		let above: Array<{ author: string; content: string }> = []
		if (current.context === 'above' && messageId) {
			above = await messagesAbove(channelId, messageId, 3)
		}

		try {
			log(`asking ${current.provider} (${currentModel()})`)
			const answer = await ask({
				provider: current.provider,
				key: current.apiKey,
				accountId: current.accountId,
				model: currentModel(),
				language: current.language,
				quote: quote ?? null,
				above,
				typed,
				history,
			})
			const next = [...withMine, aiMessage(answer)]
			setList(next)
			save(next)
			log(`answer: ${answer.length} characters`)
		} catch (failure) {
			noteError('ask', failure)
			const kind = (failure as { kind?: FailureKind })?.kind
			const next = [...withMine, aiMessage(shortFor(kind), true)]
			setList(next)
			save(next)
		} finally {
			setBusy(false)
		}
	}

	function submit() {
		const text = draft.trim()
		if (!text || busy) return
		setDraft('')
		void send(text, undefined, list, null, null)
	}

	function retry(message: Message) {
		const at = list.findIndex(item => item.id === message.id)
		if (at < 1) return
		const mine = list[at - 1]
		if (mine.role !== 'user') return
		// Drop the answer and the question it answered, then ask again, so the
		// thread keeps one copy of each.
		const without = list.slice(0, at - 1)
		setList(without)
		save(without)
		void send(mine.text, mine.quote, without, null, null)
	}

	function remove(message: Message) {
		const next = list.filter(item => item.id !== message.id)
		setList(next)
		save(next)
	}

	function startNew() {
		Alert.alert('New chat', 'The conversation on this phone is cleared.', [
			{ text: 'Cancel', style: 'cancel' },
			{
				text: 'Clear',
				style: 'destructive',
				onPress: () => {
					setList([])
					save([])
					log('chat cleared')
				},
			},
		])
	}

	function copy(message: Message) {
		const problem = copyText(message.text)
		toast(problem ?? 'Copied', 'com.z3em99.ai.copy')
	}

	function jump(id: string) {
		jumpTo.current = id
		setSearching(false)
		setHighlight(id)
		setTimeout(() => {
			const y = offsets.current[id]
			if (typeof y === 'number') {
				scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true })
			}
			jumpTo.current = null
		}, 60)
		setTimeout(() => setHighlight(null), 2200)
	}

	const results = query.trim()
		? list.filter(message => {
				const needle = query.trim().toLowerCase()
				return (
					message.text.toLowerCase().includes(needle) ||
					(message.quote?.content ?? '').toLowerCase().includes(needle)
				)
			})
		: []

	const model = currentModel()

	return (
		<Modal
			visible={visible}
			animationType="slide"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			<View style={styles.screen}>
				<KeyboardAvoidingView
					style={styles.flex}
					behavior={Platform.OS === 'ios' ? 'padding' : undefined}
				>
					{searching ? (
						<View style={styles.header}>
							<Pressable
								style={styles.iconButton}
								onPress={() => {
									setSearching(false)
									setQuery('')
								}}
								accessibilityLabel="Close search"
							>
								<Text style={styles.backGlyph}>‹</Text>
							</Pressable>
							<TextInput
								style={styles.searchInput}
								value={query}
								onChangeText={setQuery}
								placeholder="Search this chat"
								placeholderTextColor={palette.dim}
								autoFocus
							/>
						</View>
					) : (
						<View style={styles.header}>
							<Pressable
								style={styles.iconButton}
								onPress={onClose}
								accessibilityLabel="Back"
							>
								<Text style={styles.backGlyph}>‹</Text>
							</Pressable>
							<View style={styles.avatar}>
								<Text style={styles.avatarGlyph}>✦</Text>
							</View>
							<View style={styles.headerText}>
								<Text style={styles.name}>AI</Text>
								<Text style={styles.model} numberOfLines={1}>
									{model}
								</Text>
							</View>
							<Pressable
								style={styles.iconButton}
								onPress={() => setSearching(true)}
								accessibilityLabel="Search this chat"
							>
								<Text style={styles.iconGlyph}>⌕</Text>
							</Pressable>
							<Pressable
								style={styles.iconButton}
								onPress={startNew}
								accessibilityLabel="New chat"
							>
								<Text style={styles.iconGlyph}>＋</Text>
							</Pressable>
						</View>
					)}

					{searching ? (
						<ScrollView style={styles.flex} contentContainerStyle={styles.results}>
							{query.trim() === '' ? (
								<Text style={styles.emptyHint}>Type to search everything in this chat.</Text>
							) : results.length === 0 ? (
								<Text style={styles.emptyHint}>Nothing said that.</Text>
							) : (
								results.map(message => (
									<Pressable
										key={message.id}
										style={styles.result}
										onPress={() => jump(message.id)}
									>
										<Text style={styles.resultWho}>
											{message.role === 'user' ? 'You' : 'AI'} · {timeOf(message.at)}
										</Text>
										<Text style={styles.resultText} numberOfLines={2}>
											{message.text || message.quote?.content || ''}
										</Text>
									</Pressable>
								))
							)}
						</ScrollView>
					) : (
						<ScrollView
							ref={scrollRef}
							style={styles.flex}
							contentContainerStyle={styles.thread}
							onContentSizeChange={() => {
								if (jumpTo.current) return
								scrollRef.current?.scrollToEnd({ animated: true })
							}}
						>
							{list.length === 0 ? (
								<View style={styles.empty}>
									<View style={styles.bigAvatar}>
										<Text style={styles.bigGlyph}>✦</Text>
									</View>
									<Text style={styles.emptyTitle}>AI</Text>
									<Text style={styles.emptyText}>
										The whole conversation stays here, and it is still here next time
										you open it.
									</Text>
								</View>
							) : null}

							{list.map((message, index) => (
								<View
									key={message.id}
									onLayout={event => {
										offsets.current[message.id] = event.nativeEvent.layout.y
									}}
									style={[
										styles.messageBlock,
										highlight === message.id ? styles.highlighted : null,
									]}
								>
									{message.role === 'user' ? (
										<Pressable
											onLongPress={() => setMenuFor(message)}
											delayLongPress={280}
											style={[styles.bubble, styles.mine]}
										>
											{message.quote ? (
												<View style={styles.quote}>
													<View style={styles.quoteBar} />
													<View style={styles.quoteBody}>
														<Text style={styles.quoteAuthor}>
															{message.quote.author || 'Message'}
														</Text>
														<Text style={styles.quoteText} numberOfLines={3}>
															{message.quote.content}
														</Text>
													</View>
												</View>
											) : null}
											{message.text ? (
												<Text style={styles.mineText}>{message.text}</Text>
											) : null}
										</Pressable>
									) : (
										<View style={styles.aiRow}>
											<View style={styles.smallAvatar}>
												<Text style={styles.smallGlyph}>✦</Text>
											</View>
											<Pressable
												onLongPress={() => setMenuFor(message)}
												delayLongPress={280}
												style={[
													styles.bubble,
													styles.theirs,
													message.failed ? styles.failed : null,
												]}
											>
												<Text style={styles.theirsText}>{message.text}</Text>
											</Pressable>
										</View>
									)}

									{message.role === 'ai' && !message.failed ? (
										<View style={styles.chips}>
											<Pressable style={styles.chip} onPress={() => copy(message)}>
												<Text style={styles.chipText}>Copy</Text>
											</Pressable>
											{index === list.length - 1 ? (
												<Pressable style={styles.chip} onPress={() => retry(message)}>
													<Text style={styles.chipText}>Retry</Text>
												</Pressable>
											) : null}
										</View>
									) : null}

									{message.failed ? (
										<View style={styles.chips}>
											<Pressable style={styles.chip} onPress={() => retry(message)}>
												<Text style={styles.chipText}>Retry</Text>
											</Pressable>
										</View>
									) : null}
								</View>
							))}

							{busy ? (
								<View style={styles.aiRow}>
									<View style={styles.smallAvatar}>
										<Text style={styles.smallGlyph}>✦</Text>
									</View>
									<View style={[styles.bubble, styles.theirs, styles.typing]}>
										<ActivityIndicator size="small" color={palette.muted} />
										<Text style={styles.typingText}>Thinking…</Text>
									</View>
								</View>
							) : null}
						</ScrollView>
					)}

					<View style={styles.inputRow}>
						<Pressable
							style={styles.plus}
							onPress={() => toast('Not in this chat', 'com.z3em99.ai.soon')}
							accessibilityLabel="Attach"
						>
							<Text style={styles.plusGlyph}>＋</Text>
						</Pressable>
						<View style={styles.pill}>
							<TextInput
								style={styles.input}
								value={draft}
								onChangeText={setDraft}
								placeholder="Message @AI"
								placeholderTextColor={palette.dim}
								multiline
								onSubmitEditing={submit}
								blurOnSubmit={false}
							/>
							<Pressable
								onPress={() => toast('Not in this chat', 'com.z3em99.ai.soon')}
								accessibilityLabel="Translate"
							>
								<Text style={styles.dimGlyph}>文</Text>
							</Pressable>
							<Pressable
								onPress={() => toast('Not in this chat', 'com.z3em99.ai.soon')}
								accessibilityLabel="Emoji"
							>
								<Text style={styles.dimGlyph}>☺</Text>
							</Pressable>
						</View>
						<Pressable
							style={[styles.send, !draft.trim() || busy ? styles.sendOff : null]}
							onPress={submit}
							accessibilityLabel="Send"
						>
							<Text style={styles.sendGlyph}>↑</Text>
						</Pressable>
					</View>
				</KeyboardAvoidingView>

				{menuFor ? (
					<Modal transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
						<Pressable style={styles.backdrop} onPress={() => setMenuFor(null)}>
							<View style={styles.menu}>
								<Pressable
									style={styles.menuRow}
									onPress={() => {
										copy(menuFor)
										setMenuFor(null)
									}}
								>
									<Text style={styles.menuText}>Copy</Text>
								</Pressable>
								{menuFor.role === 'ai' ? (
									<Pressable
										style={styles.menuRow}
										onPress={() => {
											retry(menuFor)
											setMenuFor(null)
										}}
									>
										<Text style={styles.menuText}>Retry</Text>
									</Pressable>
								) : null}
								<Pressable
									style={styles.menuRow}
									onPress={() => {
										remove(menuFor)
										setMenuFor(null)
									}}
								>
									<Text style={[styles.menuText, styles.menuDanger]}>Delete</Text>
								</Pressable>
							</View>
						</Pressable>
					</Modal>
				) : null}
			</View>
		</Modal>
	)
}

function aiMessage(text: string, failed = false): Message {
	return { id: newId(), role: 'ai', text, at: Date.now(), failed }
}

function timeOf(at: number): string {
	const date = new Date(at)
	return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** What the screen says about a failure. The long line stays in the log. */
function shortFor(kind: FailureKind | undefined): string {
	if (kind === 'busy') return 'Model busy, try again.'
	if (kind === 'key') return 'Check the key in the settings.'
	if (kind === 'model') return 'That model is not available. Pick another in the settings.'
	if (kind === 'network') return 'No answer. Check the connection and try again.'
	if (kind === 'empty') return 'Empty answer. Try again.'
	return 'Something went wrong. Try again.'
}

function keyProblem(current: {
	provider: string
	apiKey: string
	accountId: string
}): string {
	if (!current.apiKey.trim()) {
		return 'No key yet. Add one in the plugin settings, then try again.'
	}
	if (current.provider === 'cloudflare' && !current.accountId.trim()) {
		return 'Cloudflare needs the account ID too. Add it in the plugin settings.'
	}
	return ''
}

const styles = StyleSheet.create({
	screen: { flex: 1, backgroundColor: '#313338' },
	flex: { flex: 1 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 8,
		paddingVertical: 8,
		borderBottomWidth: 1,
		borderBottomColor: 'rgba(0,0,0,0.25)',
	},
	iconButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
	backGlyph: { color: '#dbdee1', fontSize: 26, lineHeight: 30, marginTop: -2 },
	iconGlyph: { color: '#dbdee1', fontSize: 19 },
	avatar: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarGlyph: { color: '#ffffff', fontSize: 15 },
	headerText: { flex: 1 },
	name: { color: palette.strong, fontSize: 16, fontWeight: '700' },
	model: { color: palette.muted, fontSize: 11 },
	searchInput: {
		flex: 1,
		backgroundColor: '#383a40',
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 8,
		color: palette.text,
		fontSize: 14,
		marginRight: 8,
	},
	results: { padding: 12, gap: 8 },
	emptyHint: { color: palette.muted, fontSize: 13, textAlign: 'center', paddingTop: 24 },
	result: { backgroundColor: palette.card, borderRadius: 10, padding: 12, gap: 3 },
	resultWho: { color: palette.muted, fontSize: 11, fontWeight: '700' },
	resultText: { color: palette.body, fontSize: 13, lineHeight: 18 },
	thread: { padding: 12, gap: 4, paddingBottom: 16 },
	messageBlock: { gap: 4, borderRadius: 12 },
	highlighted: { backgroundColor: 'rgba(88,101,242,0.18)' },
	bubble: { maxWidth: '82%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 16 },
	mine: { alignSelf: 'flex-end', backgroundColor: palette.accent, borderBottomRightRadius: 5 },
	mineText: { color: '#ffffff', fontSize: 15, lineHeight: 21 },
	aiRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '88%' },
	smallAvatar: {
		width: 26,
		height: 26,
		borderRadius: 13,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 2,
	},
	smallGlyph: { color: '#ffffff', fontSize: 12 },
	theirs: { backgroundColor: '#3b3d44', borderBottomLeftRadius: 5 },
	theirsText: { color: palette.text, fontSize: 15, lineHeight: 21 },
	failed: { backgroundColor: 'rgba(237,66,69,0.16)' },
	typing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	typingText: { color: palette.muted, fontSize: 13 },
	chips: { flexDirection: 'row', gap: 8, paddingLeft: 34, paddingBottom: 4 },
	chip: {
		backgroundColor: 'rgba(255,255,255,0.08)',
		borderRadius: 8,
		paddingHorizontal: 10,
		paddingVertical: 4,
	},
	chipText: { color: '#c3c6cb', fontSize: 11, fontWeight: '700' },
	quote: {
		flexDirection: 'row',
		backgroundColor: 'rgba(0,0,0,0.18)',
		borderRadius: 8,
		marginBottom: 6,
		overflow: 'hidden',
	},
	quoteBar: { width: 2, backgroundColor: 'rgba(255,255,255,0.75)' },
	quoteBody: { flex: 1, paddingVertical: 5, paddingHorizontal: 8, gap: 1 },
	quoteAuthor: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
	quoteText: { color: 'rgba(255,255,255,0.86)', fontSize: 12, lineHeight: 16 },
	empty: { alignItems: 'center', paddingTop: 90, gap: 8, paddingHorizontal: 34 },
	bigAvatar: {
		width: 64,
		height: 64,
		borderRadius: 32,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
	},
	bigGlyph: { color: '#ffffff', fontSize: 26 },
	emptyTitle: { color: palette.strong, fontSize: 17, fontWeight: '700' },
	emptyText: { color: palette.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
	inputRow: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 8,
		paddingHorizontal: 10,
		paddingTop: 6,
		paddingBottom: 12,
	},
	plus: {
		width: 34,
		height: 34,
		borderRadius: 17,
		backgroundColor: '#383a40',
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 2,
	},
	plusGlyph: { color: '#dbdee1', fontSize: 18, lineHeight: 22 },
	pill: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		backgroundColor: '#383a40',
		borderRadius: 20,
		paddingLeft: 14,
		paddingRight: 10,
		paddingVertical: 6,
	},
	input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 5, maxHeight: 110 },
	dimGlyph: { color: palette.dim, fontSize: 15 },
	send: {
		width: 36,
		height: 36,
		borderRadius: 18,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 1,
	},
	sendOff: { opacity: 0.45 },
	sendGlyph: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 34 },
	menu: { backgroundColor: '#1e1f22', borderRadius: 12, overflow: 'hidden' },
	menuRow: { paddingVertical: 14, paddingHorizontal: 18 },
	menuText: { color: palette.text, fontSize: 15 },
	menuDanger: { color: '#f87171' },
})
