/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The answer screen: the message it is answering, the answer, and the two
 * buttons he asked for, Copy and Regenerate. The field at the bottom carries a
 * follow-up question in the same conversation.
 */
import { useEffect, useRef, useState } from 'react'
import {
	ActivityIndicator,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import { quotedMessage, typedText } from './capture'
import { messagesAbove } from './history'
import { copyText, log, noteError, toast } from './log'
import { ask, type AskInput, type FailureKind } from './providers'
import { currentModel, settings } from './store'
import { palette, metrics } from './theme'

type Status = 'idle' | 'busy' | 'done' | 'error' | 'retry'

export interface AiSheetProps {
	visible: boolean
	onClose: () => void
	/** Which chat is open, for the three messages above the quoted one. */
	channelId: string | null
	/** True when the sparkle in a chat opened it, which is when the quote and the
	 *  message box are read. The DM list row opens it with nothing to read. */
	fromComposer: boolean
}

export default function AiSheet({
	visible,
	onClose,
	channelId,
	fromComposer,
}: AiSheetProps) {
	const [status, setStatus] = useState<Status>('idle')
	const [answer, setAnswer] = useState('')
	const [error, setError] = useState('')
	const [draft, setDraft] = useState('')
	const [quote, setQuote] = useState<{ author: string; content: string } | null>(null)
	const [source, setSource] = useState('')
	const lastAsk = useRef<(AskInput & { messageId: string | null; channelId: string | null }) | null>(null)
	const inputRef = useRef<TextInput | null>(null)

	// A fresh open asks straight away when there is something to ask about.
	useEffect(() => {
		if (!visible) return
		const current = settings()
		setStatus('idle')
		setAnswer('')
		setError('')
		setDraft('')

		const reply = fromComposer ? quotedMessage() : null
		const typed = fromComposer ? typedText().trim() : ''
		const nextQuote = reply ? { author: reply.author, content: reply.content } : null
		setQuote(nextQuote)
		setSource(
			nextQuote && typed
				? `Replying to ${nextQuote.author || 'a message'}`
				: nextQuote
					? `Replying to ${nextQuote.author || 'a message'}`
					: typed
						? 'From what you typed'
						: 'Ask anything',
		)

		const problem = keyProblem(current)
		if (problem) {
			setStatus('error')
			setError(problem)
			return
		}
		if (!nextQuote && !typed) {
			setTimeout(() => inputRef.current?.focus(), 250)
			return
		}

		void run({
			provider: current.provider,
			key: current.apiKey,
			model: currentModel(),
			language: current.language,
			quote: nextQuote,
			above: [],
			typed,
			messageId: reply?.id ?? null,
			channelId,
		})
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [visible])

	async function run(input: AskInput & { messageId: string | null; channelId: string | null }) {
		const current = settings()
		const problem = keyProblem(current)
		if (problem) {
			setStatus('error')
			setError(problem)
			return
		}
		setStatus('busy')
		setError('')
		setAnswer('')

		let above: Array<{ author: string; content: string }> = []
		if (current.context === 'above' && input.messageId) {
			above = await messagesAbove(input.channelId, input.messageId, 3)
		}

		const ready: AskInput = {
			provider: current.provider,
			key: current.apiKey,
			accountId: current.accountId,
			model: currentModel(),
			language: current.language,
			quote: input.quote,
			above,
			typed: input.typed,
		}
		lastAsk.current = { ...ready, messageId: input.messageId, channelId: input.channelId }

		try {
			log(`asking ${ready.provider} (${ready.model})`)
			const text = await ask(ready)
			setAnswer(text)
			setStatus('done')
			log(`answer: ${text.length} characters`)
		} catch (failure) {
			// The whole line goes to the log; the screen gets one short sentence.
			noteError('ask', failure)
			const kind = (failure as { kind?: FailureKind })?.kind
			setError(shortFor(kind))
			setStatus(kind === 'key' || kind === 'model' ? 'error' : 'retry')
		}
	}

	function send() {
		const text = draft.trim()
		if (!text || status === 'busy') return
		setDraft('')
		void run({
			provider: settings().provider,
			key: settings().apiKey,
			accountId: settings().accountId,
			model: currentModel(),
			language: settings().language,
			quote,
			above: [],
			typed: text,
			messageId: null,
			channelId,
		})
	}

	function copy() {
		if (!answer) return
		const problem = copyText(answer)
		toast(problem ?? 'Copied', 'com.z3em99.ai.copy')
	}

	const current = settings()

	return (
		<Modal
			visible={visible}
			transparent
			animationType="slide"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			<View style={styles.backdrop}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
				<View style={styles.sheet}>
					<View style={styles.handle} />

					<View style={styles.header}>
						<View style={styles.badge}>
							<Text style={styles.badgeGlyph}>✦</Text>
						</View>
						<View style={styles.headerText}>
							<Text style={styles.title}>AI</Text>
							<Text style={styles.subtitle}>{source}</Text>
						</View>
						<Pressable style={styles.close} onPress={onClose} accessibilityLabel="Close">
							<Text style={styles.closeGlyph}>✕</Text>
						</Pressable>
					</View>

					<ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody}>
						{quote ? (
							<>
								<Text style={styles.tag}>
									Replying to {(quote.author || 'a message').toUpperCase()}
								</Text>
								<View style={styles.quote}>
									<View style={styles.quoteBar} />
									<View style={styles.quoteBody}>
										<Text style={styles.quoteAuthor}>{quote.author || 'Message'}</Text>
										<Text style={styles.quoteText}>{quote.content}</Text>
									</View>
								</View>
							</>
						) : null}

						{status === 'busy' ? (
							<View style={styles.busyRow}>
								<ActivityIndicator color={palette.accent} />
								<Text style={styles.busyText}>Thinking…</Text>
							</View>
						) : null}

						{answer ? <Text style={styles.answer} selectable>{answer}</Text> : null}

						{error ? <Text style={styles.error}>{error}</Text> : null}

						{status === 'retry' ? (
							<View style={styles.actions}>
								<Pressable
									style={[styles.button, styles.primary]}
									onPress={() => {
										const previous = lastAsk.current
										if (!previous) return
										void run(previous)
									}}
								>
									<Text style={styles.primaryText}>Retry</Text>
								</Pressable>
							</View>
						) : null}

						{status === 'done' || answer ? (
							<View style={styles.actions}>
								<Pressable style={[styles.button, styles.primary]} onPress={copy}>
									<Text style={styles.primaryText}>Copy</Text>
								</Pressable>
								<Pressable
									style={styles.button}
									onPress={() => {
										const previous = lastAsk.current
										if (!previous) return
										void run(previous)
									}}
								>
									<Text style={styles.buttonText}>Regenerate</Text>
								</Pressable>
							</View>
						) : null}

						<Text style={styles.model}>
							{providerLabel(current.provider)} · {currentModel()}
						</Text>
					</ScrollView>

					<View style={styles.inputRow}>
						<TextInput
							ref={inputRef}
							style={styles.input}
							placeholder="Ask anything…"
							placeholderTextColor={palette.dim}
							value={draft}
							onChangeText={setDraft}
							multiline
							onSubmitEditing={send}
							returnKeyType="send"
							blurOnSubmit={false}
						/>
						<Pressable
							style={[styles.send, !draft.trim() || status === 'busy' ? styles.sendOff : null]}
							onPress={send}
							accessibilityLabel="Send"
						>
							<Text style={styles.sendGlyph}>↑</Text>
						</Pressable>
					</View>
				</View>
			</View>
		</Modal>
	)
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

function providerLabel(provider: string): string {
	if (provider === 'gemini') return 'Gemini'
	if (provider === 'openai') return 'OpenAI'
	if (provider === 'cloudflare') return 'Cloudflare'
	if (provider === 'openrouter') return 'OpenRouter'
	return 'Groq'
}

/** What is missing before a request can go out, or an empty string. */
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
	backdrop: {
		flex: 1,
		backgroundColor: palette.backdrop,
		justifyContent: 'flex-end',
	},
	sheet: {
		backgroundColor: palette.sheet,
		borderTopLeftRadius: metrics.sheetRadius,
		borderTopRightRadius: metrics.sheetRadius,
		paddingTop: 8,
		maxHeight: '92%',
		minHeight: 300,
	},
	handle: {
		alignSelf: 'center',
		width: 36,
		height: 4,
		borderRadius: 2,
		backgroundColor: 'rgba(255,255,255,0.22)',
		marginBottom: 10,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: metrics.pad,
		paddingBottom: 12,
		borderBottomWidth: 1,
		borderBottomColor: palette.line,
	},
	badge: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
	},
	badgeGlyph: { color: '#ffffff', fontSize: 16 },
	headerText: { flex: 1 },
	title: { color: palette.strong, fontSize: 17, fontWeight: '700' },
	subtitle: { color: palette.muted, fontSize: 12, marginTop: 1 },
	close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
	closeGlyph: { color: palette.muted, fontSize: 16, fontWeight: '600' },
	scroll: { flexGrow: 0 },
	scrollBody: { paddingHorizontal: metrics.pad, paddingTop: 12, paddingBottom: 8, gap: 10 },
	tag: {
		color: palette.muted,
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 0.6,
	},
	quote: { flexDirection: 'row', backgroundColor: palette.cardSoft, borderRadius: 8 },
	quoteBar: { width: 2, backgroundColor: palette.accent, borderTopLeftRadius: 8, borderBottomLeftRadius: 8 },
	quoteBody: { flex: 1, paddingVertical: 9, paddingHorizontal: 10, gap: 2 },
	quoteAuthor: { color: palette.body, fontSize: 12, fontWeight: '700' },
	quoteText: { color: '#c3c6cb', fontSize: 13, lineHeight: 18 },
	busyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
	busyText: { color: palette.muted, fontSize: 13 },
	answer: { color: palette.text, fontSize: 15, lineHeight: 23 },
	error: { color: palette.danger, fontSize: 13, lineHeight: 19 },
	actions: { flexDirection: 'row', gap: 8, paddingTop: 2 },
	button: {
		paddingHorizontal: 15,
		paddingVertical: 9,
		borderRadius: 10,
		backgroundColor: 'rgba(255,255,255,0.09)',
	},
	primary: { backgroundColor: palette.accent },
	primaryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
	buttonText: { color: palette.text, fontSize: 13, fontWeight: '700' },
	model: { color: palette.dim, fontSize: 11, paddingTop: 2 },
	inputRow: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 8,
		marginHorizontal: metrics.pad,
		marginTop: 4,
		marginBottom: 14,
		backgroundColor: '#383a40',
		borderRadius: 22,
		paddingLeft: 16,
		paddingRight: 6,
		paddingVertical: 5,
	},
	input: {
		flex: 1,
		color: palette.text,
		fontSize: 14,
		paddingVertical: 6,
		maxHeight: 110,
	},
	send: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: palette.accent,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 2,
	},
	sendOff: { opacity: 0.45 },
	sendGlyph: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
})
