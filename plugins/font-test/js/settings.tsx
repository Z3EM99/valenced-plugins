import { Component, useEffect, useMemo, useState } from 'react'
import {
	Image,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import RealPage from '@valenced/components/Page'
import { Stores } from '@valenced/discord/flux'
import { FrontFontIds } from './fonts'
import { faceOf, fontEntries } from './library'
import type { ReactNode } from 'react'
import type { FontEntry } from './library'

/** Page's props are typed as StackProps, which leaves children out even though it renders them. */
const Page = RealPage as unknown as (props: { children?: ReactNode }) => ReactNode

/**
 * The palette the design was approved in, on Discord's dark base. Deliberately
 * fixed: this plugin is a test bed for how a font's languages and example read,
 * and a theme colour changing underneath would move the thing being judged.
 */
const Palette = {
	card: '#2b2d31',
	inner: '#232428',
	border: '#3f4147',
	text: '#f2f3f5',
	muted: '#b5bac1',
	dim: '#949ba4',
	blue: '#5865f2',
	button: '#4e5058',
}

/** Drawn in the example while the field is still empty. */
const DefaultWord = 'أهلا'

/** Discord's display name fonts by id, for an account that has a name style. */
const NameStyleFonts: Record<number, string> = {
	1: 'Bangers',
	2: 'BioRhyme',
	3: 'CherryBombOne',
	4: 'Chicle',
	5: 'Compagnon',
	6: 'MuseoModerno',
	7: 'NeoCastel',
	8: 'PixelifySans',
	9: 'Ribes',
	10: 'Sinistre',
	12: 'ZillaSlab',
	13: 'PlaypenSans',
	14: 'Orbitron',
	15: 'NewRocker',
	16: 'Kalam',
}

interface Account {
	name: string
	avatar?: string
	/** The family of the account's own name style, when it has one. */
	styleFont?: string
}

type Route = { page: 'main' } | { page: 'list' } | { page: 'font'; key: string }

/**
 * A settings screen that throws takes the plugin row down with it, so anything
 * unexpected is caught here and shown as a line of text instead. This has to be
 * a class: a try/catch around a component's return catches nothing, because the
 * component body runs later, inside React's own render.
 */
class Guard extends Component<{ children?: ReactNode }, { message?: string }> {
	state: { message?: string } = {}

	static getDerivedStateFromError(error: unknown) {
		return { message: String(error) }
	}

	render() {
		if (this.state.message !== undefined) {
			return (
				<Page>
					<View style={styles.page}>
						<Text style={styles.title}>Font Test</Text>
						<Text style={styles.subtitle}>
							The screen could not be drawn: {this.state.message}
						</Text>
					</View>
				</Page>
			)
		}
		return this.props.children as ReactNode
	}
}

export default function SettingsComponent() {
	return (
		<Guard>
			<FontTestScreen />
		</Guard>
	)
}

function FontTestScreen() {
	const [route, setRoute] = useState<Route>({ page: 'main' })
	const [word, setWord] = useState('')
	const account = useAccount()
	const entries = useMemo(() => fontEntries(), [])

	if (route.page === 'list') {
		return (
			<FontListPage
				entries={entries}
				onBack={() => setRoute({ page: 'main' })}
				onOpen={key => setRoute({ page: 'font', key })}
			/>
		)
	}

	if (route.page === 'font') {
		const entry = entries.find(item => item.key === route.key)
		if (entry) {
			return (
				<FontPage
					entry={entry}
					account={account}
					word={word}
					onWord={setWord}
					onBack={() => setRoute({ page: 'list' })}
				/>
			)
		}
	}

	return (
		<FrontPage
			entries={entries}
			account={account}
			word={word}
			onWord={setWord}
			onMore={() => setRoute({ page: 'list' })}
		/>
	)
}

/** The two fonts on the front screen, plus the way into the rest. */
function FrontPage({
	entries,
	account,
	word,
	onWord,
	onMore,
}: {
	entries: FontEntry[]
	account?: Account
	word: string
	onWord: (word: string) => void
	onMore: () => void
}) {
	const front = FrontFontIds.map(id =>
		entries.find(entry => entry.key === `own/${id}`),
	).filter((entry): entry is FontEntry => Boolean(entry))

	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<View>
					<Text style={styles.title}>Font Test</Text>
					<Text style={styles.subtitle}>
						Every font your installed plugins bring, with the languages each one
						covers.
					</Text>
				</View>

				{front.map(entry => (
					<FontCard
						key={entry.key}
						entry={entry}
						account={account}
						word={word}
						onWord={onWord}
					/>
				))}

				<Pressable style={styles.button} onPress={onMore}>
					<Text style={styles.buttonText}>See more Fonts</Text>
					<Text style={styles.buttonChevron}>{'›'}</Text>
				</Pressable>

				<Text style={styles.note}>
					The fonts here are copies, so nothing changes in Fonts & Emojis. Pick a
					font from the list to see every language it draws.
				</Text>
			</ScrollView>
		</Page>
	)
}

/** One flat list: our fonts and every font another installed plugin registers. */
function FontListPage({
	entries,
	onBack,
	onOpen,
}: {
	entries: FontEntry[]
	onBack: () => void
	onOpen: (key: string) => void
}) {
	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<BackBar onPress={onBack} />
				<View>
					<Text style={styles.title}>Fonts</Text>
					<Text style={styles.subtitle}>
						{entries.length} fonts from your installed plugins
					</Text>
				</View>

				<View style={styles.list}>
					{entries.map(entry => (
						<Pressable
							key={entry.key}
							style={styles.row}
							onPress={() => onOpen(entry.key)}
						>
							<View style={styles.rowText}>
								<Text
									style={[styles.rowName, faceStyle(entry)]}
									numberOfLines={1}
								>
									{entry.name}
								</Text>
								<Text style={styles.rowMeta} numberOfLines={1}>
									{metaOf(entry)}
								</Text>
							</View>
							<Text style={styles.chevron}>{'›'}</Text>
						</Pressable>
					))}
				</View>
			</ScrollView>
		</Page>
	)
}

function FontPage({
	entry,
	account,
	word,
	onWord,
	onBack,
}: {
	entry: FontEntry
	account?: Account
	word: string
	onWord: (word: string) => void
	onBack: () => void
}) {
	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<BackBar onPress={onBack} />

				<View>
					<Text style={[styles.detailName, faceStyle(entry)]}>{entry.name}</Text>
					<Text style={styles.subtitle}>{metaOf(entry)}</Text>
				</View>

				<Example entry={entry} account={account} word={word} onWord={onWord} />

				<View>
					<Text style={styles.eyebrow}>LANGUAGES</Text>
					<Text style={styles.eyebrowNote}>
						{entry.source.kind === 'own'
							? 'each line is drawn in this font'
							: 'as the plugin lists them'}
					</Text>
				</View>

				<View style={styles.list}>
					{entry.languages.map(language => (
						<View key={language.english} style={styles.langRow}>
							<View style={styles.langLeft}>
								<Text
									style={[
										styles.langNative,
										faceStyle(entry),
										language.rtl ? styles.rtl : null,
									]}
								>
									{language.native}
								</Text>
								<Text style={styles.langEnglish}>{language.english}</Text>
							</View>
							<Text
								style={[
									styles.langSample,
									faceStyle(entry),
									language.rtl ? styles.rtl : null,
								]}
								numberOfLines={2}
							>
								{language.sample}
							</Text>
						</View>
					))}

					{entry.undeclared ? (
						<View style={[styles.langRow, styles.langRowMuted]}>
							<Text style={[styles.langSample, styles.langMissing]}>
								This font's plugin does not list its languages.
							</Text>
						</View>
					) : null}

					{entry.source.kind === 'own' && !entry.languages.some(l => l.rtl) ? (
						<View style={[styles.langRow, styles.langRowMuted]}>
							<View style={styles.langLeft}>
								<Text style={styles.langMissing}>{'العربية'}</Text>
								<Text style={styles.langEnglish}>Arabic</Text>
							</View>
							<Text style={[styles.langSample, styles.langMissing]}>
								falls back to the phone font
							</Text>
						</View>
					) : null}
				</View>
			</ScrollView>
		</Page>
	)
}

/** One font on the front screen: name, the languages it covers, and the word. */
function FontCard({
	entry,
	account,
	word,
	onWord,
}: {
	entry: FontEntry
	account?: Account
	word: string
	onWord: (word: string) => void
}) {
	const shown = entry.languages.slice(0, 4)
	const rest = entry.languages.length - shown.length

	return (
		<View style={styles.card}>
			<View style={styles.cardHead}>
				<Text style={[styles.cardName, faceStyle(entry)]} numberOfLines={1}>
					{entry.name}
				</Text>
				<Text style={styles.cardFamily}>{entry.family}</Text>
			</View>

			<Text style={styles.eyebrow}>LANGUAGES</Text>
			<View style={styles.chips}>
				{shown.map(language => (
					<View key={language.english} style={styles.chip}>
						<Text style={[styles.chipText, faceStyle(entry)]}>
							{language.native}
						</Text>
					</View>
				))}
				{rest > 0 ? (
					<View style={styles.chip}>
						<Text style={[styles.chipText, faceStyle(entry)]}>{`+${rest}`}</Text>
					</View>
				) : null}
			</View>

			<Example entry={entry} account={account} word={word} onWord={onWord} />
		</View>
	)
}

/**
 * A message header with the account's own name and picture, the word drawn in
 * the font, and the field he types in.
 */
function Example({
	entry,
	account,
	word,
	onWord,
}: {
	entry: FontEntry
	account?: Account
	word: string
	onWord: (word: string) => void
}) {
	const face = faceStyle(entry)
	const nameFace = account?.styleFont
		? { fontFamily: account.styleFont }
		: (face ?? undefined)
	const shown = word.trim() ? word : DefaultWord
	const rtl = isRtl(shown)
	const caret = useBlink()
	const [focused, setFocused] = useState(false)

	return (
		<View style={styles.example}>
			<View style={styles.exampleHead}>
				<Avatar account={account} />
				<Text style={[styles.exampleName, nameFace]} numberOfLines={1}>
					{account?.name ?? 'You'}
				</Text>
				<Text style={styles.exampleTime}>today at 12:14</Text>
			</View>

			<Text
				style={[styles.preview, face, rtl ? styles.rtl : null]}
				numberOfLines={2}
			>
				{shown}
			</Text>

			<View style={styles.field}>
				{!rtl && !focused ? <Caret on={caret} /> : null}
				<TextInput
					style={[styles.input, face, rtl ? styles.rtl : null]}
					value={word}
					onChangeText={onWord}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
					placeholder={DefaultWord}
					placeholderTextColor={Palette.dim}
					selectionColor={Palette.blue}
					maxLength={40}
				/>
				{rtl && !focused ? <Caret on={caret} /> : null}
			</View>
		</View>
	)
}

/**
 * The thin line that blinks in the empty field, so it reads as something to tap.
 * A plain interval rather than Animated: the plugin bundler rewrites imported
 * symbols inside member expressions, and `Animated.View` came out of it as a
 * broken property chain that threw on the first paint.
 */
function Caret({ on }: { on: boolean }) {
	return <View style={[styles.caret, { opacity: on ? 1 : 0 }]} />
}

function useBlink(): boolean {
	const [on, setOn] = useState(true)

	useEffect(() => {
		const timer = setInterval(() => setOn(value => !value), 520)
		return () => clearInterval(timer)
	}, [])

	return on
}

function Avatar({ account }: { account?: Account }) {
	if (account?.avatar) {
		return <Image source={{ uri: account.avatar }} style={styles.avatar} />
	}

	return (
		<View style={styles.avatar}>
			<Text style={styles.avatarLetter}>
				{(account?.name ?? 'Y').trim().charAt(0).toUpperCase()}
			</Text>
		</View>
	)
}

function BackBar({ onPress }: { onPress: () => void }) {
	return (
		<Pressable style={styles.back} onPress={onPress} hitSlop={12}>
			<Text style={styles.backText}>{'‹'}</Text>
			<Text style={styles.backLabel}>Fonts</Text>
		</Pressable>
	)
}

/** Family, language count and the plugin the font came from. */
function metaOf(entry: FontEntry): string {
	const count =
		entry.languages.length === 1
			? '1 language'
			: `${entry.languages.length} languages`
	const languages = entry.undeclared ? 'languages not listed' : count
	return `${entry.family}   ·   ${languages}   ·   from ${entry.plugin}`
}

/** The font family to draw in, or undefined when the native side refused. */
function faceStyle(entry: FontEntry) {
	const family = faceOf(entry)
	return family ? { fontFamily: family } : undefined
}

/** The signed-in account: display name, picture, and name style font. */
function useAccount(): Account | undefined {
	return useMemo(() => {
		try {
			const user = (Stores as any).UserStore?.getCurrentUser?.()
			if (!user) return undefined

			const hash: string | null = user.avatar ?? null
			const animated = typeof hash === 'string' && hash.startsWith('a_')
			const styleFont = NameStyleFonts[user.displayNameStyles?.font_id as number]

			return {
				name: user.globalName || user.username || 'You',
				avatar: hash
					? `https://cdn.discordapp.com/avatars/${user.id}/${hash}.${
							animated ? 'gif' : 'png'
						}?size=80`
					: undefined,
				styleFont,
			}
		} catch {
			return undefined
		}
	}, [])
}

/** Arabic and other right-to-left scripts start a right-aligned field. */
function isRtl(text: string): boolean {
	return /[\u0590-\u08ff]/.test(text)
}

const styles = StyleSheet.create({
	page: {
		paddingHorizontal: 16,
		paddingBottom: 32,
		gap: 18,
	},
	title: {
		fontSize: 28,
		fontWeight: '700',
		color: Palette.text,
	},
	subtitle: {
		marginTop: 6,
		fontSize: 14,
		color: Palette.dim,
	},
	card: {
		backgroundColor: Palette.card,
		borderColor: Palette.border,
		borderWidth: 1,
		borderRadius: 18,
		padding: 16,
		gap: 10,
	},
	cardHead: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		gap: 12,
	},
	cardName: {
		flexShrink: 1,
		fontSize: 26,
		color: Palette.text,
	},
	cardFamily: {
		fontSize: 12,
		color: Palette.dim,
	},
	eyebrow: {
		fontSize: 11,
		letterSpacing: 0.6,
		fontWeight: '700',
		color: Palette.dim,
	},
	eyebrowNote: {
		position: 'absolute',
		right: 0,
		bottom: 0,
		fontSize: 12,
		color: Palette.dim,
	},
	chips: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		backgroundColor: Palette.border,
		borderRadius: 15,
		paddingHorizontal: 14,
		paddingVertical: 6,
	},
	chipText: {
		fontSize: 14,
		color: Palette.text,
	},
	example: {
		backgroundColor: Palette.inner,
		borderColor: '#34363c',
		borderWidth: 1,
		borderRadius: 14,
		padding: 14,
		gap: 10,
	},
	exampleHead: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	avatar: {
		width: 26,
		height: 26,
		borderRadius: 13,
		backgroundColor: Palette.blue,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarLetter: {
		fontSize: 13,
		fontWeight: '700',
		color: '#ffffff',
	},
	exampleName: {
		flexShrink: 1,
		fontSize: 15,
		fontWeight: '700',
		color: Palette.text,
	},
	exampleTime: {
		fontSize: 12,
		color: Palette.dim,
	},
	preview: {
		marginTop: 2,
		fontSize: 30,
		color: Palette.text,
	},
	field: {
		flexDirection: 'row',
		alignItems: 'center',
		borderBottomWidth: 1,
		borderBottomColor: Palette.border,
		paddingBottom: 4,
	},
	input: {
		flex: 1,
		paddingVertical: 6,
		fontSize: 20,
		color: Palette.text,
	},
	caret: {
		width: 2,
		height: 22,
		backgroundColor: Palette.text,
	},
	rtl: {
		textAlign: 'right',
		writingDirection: 'rtl',
	},
	button: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
		backgroundColor: Palette.button,
		borderRadius: 14,
		paddingVertical: 14,
	},
	buttonText: {
		fontSize: 16,
		fontWeight: '600',
		color: Palette.text,
	},
	buttonChevron: {
		fontSize: 20,
		color: Palette.text,
	},
	note: {
		fontSize: 12,
		lineHeight: 18,
		color: Palette.dim,
	},
	list: {
		gap: 10,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		backgroundColor: Palette.card,
		borderColor: Palette.border,
		borderWidth: 1,
		borderRadius: 16,
		paddingHorizontal: 16,
		paddingVertical: 14,
	},
	rowText: {
		flex: 1,
		gap: 4,
	},
	rowName: {
		fontSize: 20,
		color: Palette.text,
	},
	rowMeta: {
		fontSize: 12,
		color: Palette.dim,
	},
	chevron: {
		fontSize: 24,
		color: Palette.dim,
	},
	detailName: {
		fontSize: 30,
		color: Palette.text,
	},
	langRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		backgroundColor: Palette.card,
		borderRadius: 14,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	langRowMuted: {
		opacity: 0.6,
	},
	langLeft: {
		minWidth: 96,
		gap: 2,
	},
	langNative: {
		fontSize: 18,
		color: Palette.text,
	},
	langEnglish: {
		fontSize: 12,
		color: Palette.dim,
	},
	langSample: {
		flex: 1,
		fontSize: 15,
		color: Palette.muted,
	},
	langMissing: {
		fontSize: 13,
		color: Palette.dim,
	},
	back: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingVertical: 4,
	},
	backText: {
		fontSize: 26,
		color: Palette.text,
	},
	backLabel: {
		fontSize: 14,
		color: Palette.dim,
	},
})
