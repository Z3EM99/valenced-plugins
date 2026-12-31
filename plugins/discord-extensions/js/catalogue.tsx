/**
 * The catalogue: a search field, then one row per Discord extension. A row
 * shows the name, a line about it and its category; tapping it opens that
 * extension's Chrome Web Store page in the browser.
 */
import Page from '@valenced/components/Page'
import { useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { checkedOn, entries, filter, storeUrl } from './data'
import type { Entry } from './data'
import { log, noteError, toast } from './log'
import { metrics, palette } from './theme'

/** Opens the store page of one extension. */
function open(entry: Entry): void {
	const url = storeUrl(entry)
	try {
		log(`open: ${entry.name}`)
		void Linking.openURL(url)
	} catch (error) {
		noteError('open', error)
		toast('Could not open the store page')
	}
}

function Row({ entry, last }: { entry: Entry; last: boolean }) {
	const meta = [entry.category, entry.users ? `${entry.users} users` : ''].filter(Boolean).join(' · ')

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${entry.name}, ${entry.category}`}
			onPress={() => open(entry)}
			style={({ pressed }) => [
				styles.row,
				last && styles.rowLast,
				pressed && styles.pressed,
			]}
		>
			<View style={styles.rowBody}>
				<Text style={styles.name} numberOfLines={1}>
					{entry.name}
				</Text>
				<Text style={styles.desc} numberOfLines={2}>
					{entry.description}
				</Text>
				<Text style={styles.meta} numberOfLines={1}>
					{meta}
				</Text>
			</View>
			<Text style={styles.chevron}>›</Text>
		</Pressable>
	)
}

export default function CatalogueScreen() {
	const [query, setQuery] = useState('')

	let list: Entry[] = entries
	try {
		list = filter(query)
	} catch (error) {
		noteError('search', error)
	}

	const count =
		query.trim().length === 0
			? `${entries.length} extensions`
			: `${list.length} of ${entries.length}`

	return (
		<Page>
			<View style={styles.page}>
				<View style={styles.field}>
					<TextInput
						accessibilityLabel="Search extensions"
						autoCapitalize="none"
						autoCorrect={false}
						onChangeText={setQuery}
						placeholder="Search extensions"
						placeholderTextColor={palette.muted}
						style={styles.input}
						value={query}
					/>
				</View>

				<Text style={styles.count}>{count}</Text>

				<ScrollView
					contentContainerStyle={styles.list}
					keyboardShouldPersistTaps="handled"
					style={styles.scroll}
				>
					<View style={styles.card}>
						{list.length === 0 ? (
							<Text style={styles.empty}>Nothing matches that search.</Text>
						) : (
							list.map((entry, index) => (
								<Row key={entry.id} entry={entry} last={index === list.length - 1} />
							))
						)}
					</View>

					<Text style={styles.foot}>
						{checkedOn ? `Store pages checked ${checkedOn}` : 'Store pages checked by hand'}
					</Text>
				</ScrollView>
			</View>
		</Page>
	)
}

const styles = StyleSheet.create({
	page: {
		backgroundColor: palette.backdrop,
		flex: 1,
		paddingHorizontal: metrics.pad,
		paddingTop: 8,
	},
	field: {
		backgroundColor: palette.card,
		borderRadius: metrics.radius,
		paddingHorizontal: 14,
	},
	input: {
		color: palette.strong,
		fontSize: 16,
		height: 46,
		padding: 0,
	},
	count: {
		color: palette.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.4,
		marginBottom: 8,
		marginTop: 14,
		textTransform: 'uppercase',
	},
	scroll: {
		flex: 1,
	},
	list: {
		paddingBottom: 40,
	},
	card: {
		backgroundColor: palette.card,
		borderRadius: metrics.radius,
		overflow: 'hidden',
	},
	row: {
		alignItems: 'center',
		borderBottomColor: palette.line,
		borderBottomWidth: 1,
		flexDirection: 'row',
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	rowLast: {
		borderBottomWidth: 0,
	},
	pressed: {
		backgroundColor: palette.cardSoft,
	},
	rowBody: {
		flex: 1,
	},
	name: {
		color: palette.strong,
		fontSize: 16,
		fontWeight: '600',
	},
	desc: {
		color: palette.text,
		fontSize: 13,
		marginTop: 3,
	},
	meta: {
		color: palette.muted,
		fontSize: 12,
		marginTop: 5,
	},
	chevron: {
		color: palette.muted,
		fontSize: 22,
		marginLeft: 10,
	},
	empty: {
		color: palette.muted,
		fontSize: 14,
		padding: 16,
	},
	foot: {
		color: palette.muted,
		fontSize: 12,
		marginTop: 14,
		paddingHorizontal: 4,
		textAlign: 'center',
	},
})
