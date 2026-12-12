import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { idsOf, labelOf, type Section } from './layout'
import type { Palette, ThemeChoice } from './theme'

/**
 * The plugin's own theme screen: a preview of the plugin page in the chosen
 * colours, then every theme the app has, with the chosen one ringed.
 */

interface Props {
	choices: ThemeChoice[]
	current: string
	sections: Section[]
	titleOf: (id: string) => string
	C: Palette
	onPick: (value: string) => void
	onBack: () => void
}

export default function ThemeScreen(props: Props) {
	const { choices, current, C } = props
	const styles = makeStyles(C)

	const fixed = choices.filter(item => !item.strips)
	const gradients = choices.filter(item => item.strips)

	const picked = choices.find(item => item.value === current) ?? choices[0]

	const rows: string[] = []
	for (const section of props.sections) {
		const label = labelOf(section)
		if (label) rows.push(label)
		for (const id of idsOf(section).slice(0, 1)) rows.push(props.titleOf(id))
		if (rows.length > 5) break
	}

	return (
		<View style={styles.screen}>
			<View style={styles.bar}>
				<Pressable onPress={props.onBack} hitSlop={12} style={styles.barButton}>
					<Text style={styles.barButtonText}>‹</Text>
				</Pressable>
				<Text style={styles.barTitle}>Plugin theme</Text>
				<View style={styles.barButton} />
			</View>

			<ScrollView contentContainerStyle={styles.content}>
				<View style={styles.preview}>
					<Text style={styles.previewTitle}>Settings Layout</Text>
					<Text style={styles.previewSub}>This page, in the theme you pick</Text>

					<View style={styles.card}>
						<Text style={styles.cardTitle}>Edit layout</Text>
						<Text style={styles.cardBody}>
							Opens the list here so you can move things around.
						</Text>
						<View style={styles.button}>
							<Text style={styles.buttonText}>Edit layout</Text>
						</View>
					</View>

					<View style={styles.card}>
						<Text style={styles.cardTitle}>Theme</Text>
						<Text style={styles.cardBody}>{picked?.label ?? 'Match Appearance'}</Text>
						<View style={styles.buttonGhost}>
							<Text style={styles.buttonGhostText}>Edit Plugin Theme</Text>
						</View>
					</View>

					<View style={styles.pill}>
						<Text style={styles.pillText}>Hold to move · drag · Done saves</Text>
					</View>

					<View style={styles.card}>
						{rows.map((row, index) => (
							<View
								key={`${row}-${index}`}
								style={[styles.row, index === 0 && styles.rowFirst]}
							>
								<Text style={styles.rowText} numberOfLines={1}>
									{row}
								</Text>
								<Text style={styles.rowMark}>{index % 2 === 0 ? '✕' : '›'}</Text>
							</View>
						))}
					</View>
				</View>
			</ScrollView>

			<View style={styles.footer}>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.swatches}
				>
					{fixed.map(item => (
						<Pressable
							key={item.value}
							onPress={() => props.onPick(item.value)}
							style={[
								styles.swatch,
								{ backgroundColor: item.preview.bg },
								item.value === (picked?.value ?? 'auto') && styles.swatchOn,
							]}
						>
							<View
								style={[
									styles.swatchCard,
									{ backgroundColor: item.preview.card },
								]}
							/>
							<View
								style={[styles.swatchLine, { backgroundColor: item.preview.text }]}
							/>
							<View
								style={[styles.swatchLine, { backgroundColor: item.preview.line }]}
							/>
						</Pressable>
					))}
				</ScrollView>

				{gradients.length > 0 ? (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.presets}
					>
						{gradients.map(item => (
							<Pressable
								key={item.value}
								onPress={() => props.onPick(item.value)}
								style={[
									styles.preset,
									item.value === picked?.value && styles.swatchOn,
								]}
							>
								{(item.strips ?? []).map((color, index) => (
									<View
										key={`${item.value}-${index}`}
										style={{ flex: 1, backgroundColor: color }}
									/>
								))}
							</Pressable>
						))}
					</ScrollView>
				) : null}

				<Text style={styles.name}>{picked?.label ?? 'Match Appearance'}</Text>
				<Text style={styles.hint}>You can always change this later!</Text>
			</View>
		</View>
	)
}

const makeStyles = (C: Palette) =>
	StyleSheet.create({
		screen: { flex: 1, backgroundColor: C.bg },
		bar: {
			height: 52,
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			paddingHorizontal: 12,
		},
		barButton: { width: 40, alignItems: 'center' },
		barButtonText: { color: C.text, fontSize: 26, lineHeight: 30 },
		barTitle: { color: C.text, fontSize: 17, fontWeight: '700' },
		content: { padding: 16, paddingBottom: 24 },
		preview: {
			borderWidth: 2,
			borderColor: C.blue,
			borderRadius: 18,
			padding: 12,
			backgroundColor: C.bg,
		},
		previewTitle: { color: C.text, fontSize: 17, fontWeight: '700', marginLeft: 4 },
		previewSub: { color: C.dim, fontSize: 12, marginTop: 2, marginBottom: 10, marginLeft: 4 },
		card: {
			backgroundColor: C.card,
			borderRadius: 12,
			padding: 12,
			marginBottom: 10,
		},
		cardTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
		cardBody: { color: C.muted, fontSize: 12, marginTop: 4, lineHeight: 17 },
		button: {
			alignSelf: 'flex-start',
			backgroundColor: C.blue,
			borderRadius: 8,
			paddingHorizontal: 14,
			paddingVertical: 8,
			marginTop: 10,
		},
		buttonText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
		buttonGhost: {
			alignSelf: 'flex-start',
			backgroundColor: C.header,
			borderRadius: 8,
			paddingHorizontal: 14,
			paddingVertical: 8,
			marginTop: 10,
		},
		buttonGhostText: { color: C.text, fontSize: 13, fontWeight: '600' },
		pill: {
			alignSelf: 'center',
			backgroundColor: C.blue,
			borderRadius: 999,
			paddingHorizontal: 14,
			paddingVertical: 6,
			marginBottom: 10,
		},
		pillText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
		row: {
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			paddingVertical: 9,
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: C.line,
		},
		rowFirst: { borderTopWidth: 0 },
		rowText: { color: C.text, fontSize: 13, flex: 1 },
		rowMark: { color: C.dim, fontSize: 13, marginLeft: 8 },
		footer: { paddingTop: 8, paddingBottom: 14 },
		swatches: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
		swatch: {
			width: 56,
			height: 84,
			borderRadius: 12,
			borderWidth: 2,
			borderColor: C.line,
			padding: 7,
			justifyContent: 'space-between',
		},
		swatchOn: { borderColor: C.blue, borderWidth: 2 },
		swatchCard: { height: 26, borderRadius: 6 },
		presets: { paddingHorizontal: 16, gap: 8, alignItems: 'center', paddingTop: 10 },
		preset: {
			width: 46,
			height: 62,
			borderRadius: 10,
			borderWidth: 2,
			borderColor: C.line,
			overflow: 'hidden',
		},
		swatchLine: { height: 4, borderRadius: 2, opacity: 0.85 },
		name: { color: C.text, fontSize: 16, fontWeight: '700', textAlign: 'center', marginTop: 12 },
		hint: { color: C.muted, fontSize: 12, textAlign: 'center', marginTop: 4 },
	})
