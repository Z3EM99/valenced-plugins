import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import RealPage from '@valenced/components/Page'
import { Fonts, FrontFontIds, fontById } from './fonts'
import { previewFamilyOf } from './preview'
import type { ReactNode } from 'react'
import type { FontDefinition } from './fonts'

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
	gold: '#f0b232',
	blue: '#5865f2',
	button: '#4e5058',
}

type Route = { page: 'main' } | { page: 'list' } | { page: 'font'; id: string }

export default function SettingsComponent() {
	const [route, setRoute] = useState<Route>({ page: 'main' })

	if (route.page === 'list') {
		return (
			<FontListPage
				onBack={() => setRoute({ page: 'main' })}
				onOpen={id => setRoute({ page: 'font', id })}
			/>
		)
	}

	if (route.page === 'font') {
		const font = fontById(route.id)
		if (font) {
			return (
				<FontPage font={font} onBack={() => setRoute({ page: 'list' })} />
			)
		}
	}

	return <FrontPage onMore={() => setRoute({ page: 'list' })} />
}

/** The two fonts he picked, plus the way into the rest. */
function FrontPage({ onMore }: { onMore: () => void }) {
	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<View>
					<Text style={styles.title}>Font Test</Text>
					<Text style={styles.subtitle}>
						Six fonts, to try how a font shows its languages and its example.
					</Text>
				</View>

				{FrontFontIds.map(id => {
					const font = fontById(id)
					return font ? <FontCard key={id} font={font} /> : null
				})}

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

function FontListPage({
	onBack,
	onOpen,
}: {
	onBack: () => void
	onOpen: (id: string) => void
}) {
	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<BackBar onPress={onBack} />
				<View>
					<Text style={styles.title}>Fonts</Text>
					<Text style={styles.subtitle}>
						{Fonts.length} fonts in Font Test
					</Text>
				</View>

				<View style={styles.list}>
					{Fonts.map(font => (
						<Pressable
							key={font.id}
							style={styles.row}
							onPress={() => onOpen(font.id)}
						>
							<View style={styles.rowText}>
								<Text
									style={[styles.rowName, faceOf(font)]}
									numberOfLines={1}
								>
									{font.name}
								</Text>
								<Text style={styles.rowMeta}>
									{font.family}
									{'   ·   '}
									{font.languages.length} languages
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
	font,
	onBack,
}: {
	font: FontDefinition
	onBack: () => void
}) {
	const face = faceOf(font)

	return (
		<Page>
			<ScrollView contentContainerStyle={styles.page}>
				<BackBar onPress={onBack} />

				<View>
					<Text style={[styles.detailName, face]}>{font.name}</Text>
					<Text style={styles.subtitle}>
						{font.family}
						{'   ·   '}
						{font.languages.length} languages
					</Text>
				</View>

				<Example font={font} />

				<View>
					<Text style={styles.eyebrow}>LANGUAGES</Text>
					<Text style={styles.eyebrowNote}>each line is drawn in this font</Text>
				</View>

				<View style={styles.list}>
					{font.languages.map(language => (
						<View key={language.english} style={styles.langRow}>
							<View style={styles.langLeft}>
								<Text
									style={[
										styles.langNative,
										face,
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
									face,
									language.rtl ? styles.rtl : null,
								]}
								numberOfLines={2}
							>
								{language.sample}
							</Text>
						</View>
					))}

					{font.arabic ? null : (
						<View style={[styles.langRow, styles.langRowMuted]}>
							<View style={styles.langLeft}>
								<Text style={styles.langMissing}>{'العربية'}</Text>
								<Text style={styles.langEnglish}>Arabic</Text>
							</View>
							<Text style={[styles.langSample, styles.langMissing]}>
								falls back to the phone font
							</Text>
						</View>
					)}
				</View>
			</ScrollView>
		</Page>
	)
}

/** One font on the front screen: name, the languages it covers, and a message. */
function FontCard({ font }: { font: FontDefinition }) {
	const face = faceOf(font)
	const shown = font.languages.slice(0, 4)
	const rest = font.languages.length - shown.length

	return (
		<View style={styles.card}>
			<View style={styles.cardHead}>
				<Text style={[styles.cardName, face]} numberOfLines={1}>
					{font.name}
				</Text>
				<Text style={styles.cardFamily}>{font.family}</Text>
			</View>

			<Text style={styles.eyebrow}>LANGUAGES</Text>
			<View style={styles.chips}>
				{shown.map(language => (
					<View key={language.english} style={styles.chip}>
						<Text style={[styles.chipText, face]}>{language.native}</Text>
					</View>
				))}
				{rest > 0 ? (
					<View style={styles.chip}>
						<Text style={[styles.chipText, face]}>{`+${rest}`}</Text>
					</View>
				) : null}
			</View>

			<Example font={font} />
		</View>
	)
}

/** A real message drawn in the font: Arabic right to left, English under it. */
function Example({ font }: { font: FontDefinition }) {
	const face = faceOf(font)
	const arabic = font.languages.find(language => language.rtl)
	const english = font.languages.find(language => language.english === 'English')

	return (
		<View style={styles.example}>
			<View style={styles.exampleHead}>
				<View style={styles.avatar}>
					<Text style={styles.avatarLetter}>Z</Text>
				</View>
				<Text style={styles.exampleName}>Z3EM</Text>
				<Text style={styles.exampleTime}>today at 12:14</Text>
			</View>

			{arabic ? (
				<Text style={[styles.arabic, face, styles.rtl]}>{arabic.sample}</Text>
			) : null}

			<Text style={[styles.latin, face]}>
				{english?.sample ?? 'Hello, how are you today?'}
			</Text>

			{arabic ? null : (
				<Text style={styles.fallback}>Arabic falls back to the phone font</Text>
			)}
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

/** The font family to draw in, or undefined when the native side refused. */
function faceOf(font: FontDefinition) {
	const family = previewFamilyOf(font)
	return family ? { fontFamily: family } : undefined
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
		gap: 8,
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
		fontSize: 14,
		fontWeight: '700',
		color: Palette.text,
	},
	exampleTime: {
		fontSize: 12,
		color: Palette.dim,
	},
	arabic: {
		marginTop: 4,
		fontSize: 22,
		color: Palette.text,
	},
	latin: {
		fontSize: 16,
		color: Palette.muted,
	},
	fallback: {
		fontSize: 12,
		color: Palette.dim,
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
