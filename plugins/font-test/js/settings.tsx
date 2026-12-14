import { Component, useMemo, useState } from 'react'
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
import { faceOf, fontEntries } from './library'
import type { ReactNode } from 'react'
import type { FontLanguage } from './fonts'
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

/** Shown greyed in the field while it is empty. */
const Placeholder = 'Type here'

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

type Route = { page: 'list' } | { page: 'font'; key: string }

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

/** The settings screen opens on the list: there is no front page above it. */
function FontTestScreen() {
	const [route, setRoute] = useState<Route>({ page: 'list' })
	const [word, setWord] = useState('')
	const account = useAccount()
	const entries = useMemo(() => fontEntries(), [])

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
		<FontListPage
			entries={entries}
			onOpen={key => setRoute({ page: 'font', key })}
		/>
	)
}

/** One flat list: our fonts and every font another installed plugin registers. */
function FontListPage({
	entries,
	onOpen,
}: {
	entries: FontEntry[]
	onOpen: (key: string) => void
}) {
	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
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
	const rows = languageRows(entry)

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
					{rows.map(row =>
						row.kind === 'fallback' ? (
							<View key='fallback' style={[styles.langRow, styles.langRowMuted]}>
								<View style={styles.langLeft}>
									<Text style={styles.langMissing}>{'العربية'}</Text>
									<Text style={styles.langEnglish}>Arabic</Text>
								</View>
								<Text style={[styles.langSample, styles.langMissing]}>
									This font has no Arabic letters, so the phone font draws it
								</Text>
							</View>
						) : (
						<View key={row.language.english} style={styles.langRow}>
							<View style={styles.langLeft}>
								<Text
									style={[
										styles.langNative,
										faceStyle(entry),
										row.language.rtl ? styles.rtl : null,
									]}
								>
									{row.language.native}
								</Text>
								<Text style={styles.langEnglish}>{row.language.english}</Text>
							</View>
							<Text
								style={[
									styles.langSample,
									faceStyle(entry),
									row.language.rtl ? styles.rtl : null,
								]}
								numberOfLines={2}
							>
								{row.language.sample}
							</Text>
						</View>
						),
					)}

					{entry.undeclared ? (
						<View style={[styles.langRow, styles.langRowMuted]}>
							<Text style={[styles.langSample, styles.langMissing]}>
								This font's plugin does not list its languages.
							</Text>
						</View>
					) : null}

				</View>
			</ScrollView>
		</Page>
	)
}

/**
 * English first, Arabic second, then whatever the font declares for the rest.
 * English is the phone's primary language, so it leads; Arabic follows because
 * it is the one the fonts are being judged on.
 */
function orderedLanguages(entry: FontEntry) {
	const rank = (english: string) =>
		english === 'English' ? 0 : english === 'Arabic' ? 1 : 2
	return entry.languages
		.map((language, index) => ({ language, index }))
		.sort((a, b) => rank(a.language.english) - rank(b.language.english) || a.index - b.index)
		.map(item => item.language)
}

type Row = { kind: 'language'; language: FontLanguage } | { kind: 'fallback' }

/**
 * The rows on a font page. Our own fonts that cannot draw Arabic still get an
 * Arabic row, right after English, saying it This font has no Arabic letters, so the phone font draws it.
 */
function languageRows(entry: FontEntry): Row[] {
	const ordered = orderedLanguages(entry)
	const rows: Row[] = ordered.map(language => ({ kind: 'language', language }))
	const missingArabic = entry.source.kind === 'own' && !entry.languages.some(l => l.rtl)
	if (missingArabic) {
		rows.splice(ordered[0]?.english === 'English' ? 1 : 0, 0, { kind: 'fallback' })
	}
	return rows
}

/**
 * A message header with the account's own name and picture, and the field that
 * draws the word in the font. The field is the only place the word is drawn:
 * no separate preview above it, so there is nothing to tap but the field.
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
	const rtl = isRtl(word)
	const [editing, setEditing] = useState(false)
	const empty = word.length === 0

	return (
		<View style={styles.example}>
			<View style={styles.exampleHead}>
				<Avatar account={account} />
				<Text style={[styles.exampleName, nameFace]} numberOfLines={1}>
					{account?.name ?? 'You'}
				</Text>
				<Text style={styles.exampleTime}>today at 12:14</Text>
			</View>

			<View style={styles.field}>
				{editing ? (
					<TextInput
						autoFocus
						style={[styles.input, face, rtl ? styles.rtl : null]}
						value={word}
						onChangeText={onWord}
						onBlur={() => setEditing(false)}
						onSubmitEditing={() => setEditing(false)}
						placeholder={Placeholder}
						placeholderTextColor={Palette.dim}
						maxLength={40}
						returnKeyType='done'
					/>
				) : (
					<Pressable style={styles.fieldTap} onPress={() => setEditing(true)}>
						{empty ? <View style={styles.caret} /> : null}
						<Text
							style={[
								styles.fieldText,
								empty ? styles.fieldPlaceholder : face,
								!empty && rtl ? styles.rtl : null,
							]}
							numberOfLines={1}
						>
							{empty ? Placeholder : word}
						</Text>
					</Pressable>
				)}
			</View>
		</View>
	)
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
	field: {
		backgroundColor: Palette.card,
		borderColor: Palette.border,
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 10,
		minHeight: 66,
		justifyContent: 'center',
	},
	fieldTap: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		minHeight: 40,
	},
	fieldText: {
		flexShrink: 1,
		fontSize: 30,
		color: Palette.text,
	},
	fieldPlaceholder: {
		fontSize: 20,
		color: Palette.dim,
	},
	input: {
		padding: 0,
		minHeight: 40,
		fontSize: 30,
		color: Palette.text,
	},
	caret: {
		width: 2,
		height: 24,
		borderRadius: 1,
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
