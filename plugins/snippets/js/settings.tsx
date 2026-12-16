/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { useState } from 'react'
import {
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text as RNText,
	TextInput,
	View,
} from 'react-native'
import { copyLog, toast } from './log'
import {
	bind,
	isTaken,
	normalizeCode,
	removeSnippet,
	saveSnippet,
	update,
	useSettings,
} from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings, Snippet } from './store'

interface Draft {
	/** The snippet being edited, or -1 for a new one. */
	index: number
	code: string
	text: string
}

interface Group {
	/** The heading: a digit, a capital letter, or "…" for anything else. */
	key: string
	items: { snippet: Snippet; index: number }[]
}

const BG = '#000000'
const CARD = '#1a1b1e'
const DIVIDER = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const RED = '#f23f43'
const BLUE = '#5865f2'

function icon(names: string[]): any {
	try {
		return lookupGeneratedIconComponent(...(names as [string, ...string[]]))
	} catch {
		return undefined
	}
}

const PlusIcon = icon(['PlusSmallIcon', 'PlusIcon', 'AddIcon'])
const TrashIcon = icon(['TrashIcon', 'DeleteIcon'])

/** Groups by the first character of the shortcut: digits first, then letters. */
function groupSnippets(snippets: Snippet[]): Group[] {
	const map = new Map<string, Group>()
	snippets.forEach((snippet, index) => {
		const first = normalizeCode(snippet.code).charAt(0) || '…'
		const key = /[0-9]/.test(first)
			? first
			: /[a-z]/.test(first)
				? first.toUpperCase()
				: '…'
		const group = map.get(key) ?? { key, items: [] }
		group.items.push({ snippet, index })
		map.set(key, group)
	})
	return [...map.values()].sort((a, b) => {
		const rank = (key: string) =>
			key === '…' ? 2 : /[0-9]/.test(key) ? 0 : 1
		const byRank = rank(a.key) - rank(b.key)
		return byRank !== 0 ? byRank : a.key.localeCompare(b.key)
	})
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()
	const [draft, setDraft] = useState<Draft | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [removing, setRemoving] = useState<number | null>(null)
	const [clearing, setClearing] = useState(false)

	const groups = groupSnippets(settings.snippets)

	const open = (index: number) => {
		setError(null)
		setDraft(
			index >= 0
				? {
						index,
						code: settings.snippets[index]?.code ?? '',
						text: settings.snippets[index]?.text ?? '',
					}
				: { index: -1, code: '', text: '' },
		)
	}

	const close = () => {
		setDraft(null)
		setError(null)
	}

	const save = () => {
		if (!draft) return
		const code = normalizeCode(draft.code)
		const text = draft.text.trim()
		if (!code) {
			setError('Enter the shortcut first')
			return
		}
		if (!text) {
			setError('Enter the full phrase')
			return
		}
		if (isTaken(code, draft.index)) {
			setError('That shortcut is already used — try another one.')
			return
		}
		saveSnippet(draft.index, { code, text })
		toast(draft.index >= 0 ? 'Shortcut saved' : 'Shortcut added')
		close()
	}

	const confirmRemove = () => {
		if (removing == null) return
		removeSnippet(removing)
		toast('Shortcut deleted')
		setRemoving(null)
	}

	const confirmClear = () => {
		update({ snippets: [] })
		toast('All shortcuts deleted')
		setClearing(false)
	}

	const removingSnippet =
		removing != null ? settings.snippets[removing] : undefined

	return (
		<View style={styles.page}>
			<ScrollView contentContainerStyle={styles.content}>
				<View style={styles.header}>
					<RNText style={styles.title}>Text shortcuts</RNText>
					<View style={styles.headerIcons}>
						<Pressable
							onPress={() => open(-1)}
							style={styles.headerButton}
							accessibilityRole="button"
							accessibilityLabel="Add shortcut"
						>
							{PlusIcon ? (
								<PlusIcon size="sm" />
							) : (
								<RNText style={styles.headerGlyph}>＋</RNText>
							)}
						</Pressable>
						<Pressable
							onPress={() => setClearing(true)}
							style={styles.headerButton}
							accessibilityRole="button"
							accessibilityLabel="Delete all"
						>
							{TrashIcon ? (
								<TrashIcon size="sm" />
							) : (
								<RNText style={styles.headerGlyph}>🗑</RNText>
							)}
						</Pressable>
					</View>
				</View>

				<View style={styles.switchRow}>
					<RNText style={styles.switchLabel}>Shortcuts on</RNText>
					<Switch
						value={Boolean(settings.enabled)}
						onValueChange={(value: boolean) => update({ enabled: value })}
						trackColor={{ false: '#3f4147', true: BLUE }}
						thumbColor="#ffffff"
					/>
				</View>

				{groups.length === 0 ? (
					<View style={styles.empty}>
						<RNText style={styles.emptyTitle}>No shortcuts yet</RNText>
						<RNText style={styles.emptyHint}>Tap + above to add one</RNText>
					</View>
				) : (
					groups.map(group => (
						<View key={group.key} style={styles.group}>
							<RNText style={styles.section}>{group.key}</RNText>
							<View style={styles.card}>
								{group.items.map(({ snippet, index }, position) => (
									<View
										key={`${snippet.code}-${index}`}
										style={[styles.row, position > 0 && styles.rowDivided]}
									>
										<Pressable
											style={styles.rowText}
											onPress={() => open(index)}
											accessibilityRole="button"
										>
											<RNText style={styles.code}>{snippet.code}</RNText>
											<RNText style={styles.phrase} numberOfLines={2}>
												{snippet.text}
											</RNText>
										</Pressable>
										<Pressable
											style={styles.rowButton}
											onPress={() => open(index)}
											accessibilityRole="button"
											accessibilityLabel="Edit"
										>
											<RNText style={styles.edit}>✎</RNText>
										</Pressable>
										<Pressable
											style={styles.rowButton}
											onPress={() => setRemoving(index)}
											accessibilityRole="button"
											accessibilityLabel="Delete"
										>
											<RNText style={styles.cross}>✕</RNText>
										</Pressable>
									</View>
								))}
							</View>
						</View>
					))
				)}

				<Pressable style={styles.logRow} onPress={copyLog}>
					<RNText style={styles.logText}>Copy log</RNText>
				</Pressable>
			</ScrollView>

			{/* the editor */}
			<Modal
				visible={draft != null}
				transparent
				animationType="fade"
				onRequestClose={close}
			>
				<View style={styles.backdrop}>
					<View style={styles.dialog}>
						<RNText style={styles.dialogTitle}>
							{draft && draft.index >= 0 ? 'Edit shortcut' : 'New shortcut'}
						</RNText>

						<RNText style={styles.fieldLabel}>Shortcut</RNText>
						<TextInput
							value={draft?.code ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, code: value } : current,
								)
							}
							placeholder="slm"
							placeholderTextColor="#6d7178"
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, error ? styles.inputBad : null]}
						/>

						<RNText style={[styles.fieldLabel, styles.spaced]}>
							Full phrase
						</RNText>
						<TextInput
							value={draft?.text ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, text: value } : current,
								)
							}
							placeholder="On my way, five minutes"
							placeholderTextColor="#6d7178"
							multiline
							style={[styles.input, styles.multiline]}
						/>

						{error ? <RNText style={styles.error}>{error}</RNText> : null}

						<View style={styles.buttons}>
							<Pressable
								onPress={save}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: BLUE },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Save</RNText>
							</Pressable>
							<Pressable
								onPress={close}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: '#3f4147' },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Cancel</RNText>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>

			{/* one shortcut */}
			<Modal
				visible={removing != null}
				transparent
				animationType="fade"
				onRequestClose={() => setRemoving(null)}
			>
				<View style={styles.backdrop}>
					<View style={styles.dialog}>
						<RNText style={styles.dialogTitle}>Delete this shortcut?</RNText>
						<RNText style={styles.confirmPhrase} numberOfLines={3}>
							{removingSnippet?.text ?? ''}
						</RNText>
						<RNText style={styles.confirmCode}>
							{removingSnippet?.code ?? ''}
						</RNText>
						<View style={styles.buttons}>
							<Pressable
								onPress={confirmRemove}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: RED },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Delete</RNText>
							</Pressable>
							<Pressable
								onPress={() => setRemoving(null)}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: '#3f4147' },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Cancel</RNText>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>

			{/* everything */}
			<Modal
				visible={clearing}
				transparent
				animationType="fade"
				onRequestClose={() => setClearing(false)}
			>
				<View style={styles.backdrop}>
					<View style={styles.dialog}>
						<RNText style={styles.dialogTitle}>Delete all shortcuts?</RNText>
						<RNText style={styles.confirmPhrase}>
							{`All ${settings.snippets.length} shortcuts will be removed.`}
						</RNText>
						<View style={styles.buttons}>
							<Pressable
								onPress={confirmClear}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: RED },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Delete all</RNText>
							</Pressable>
							<Pressable
								onPress={() => setClearing(false)}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									{ backgroundColor: '#3f4147' },
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.buttonText}>Cancel</RNText>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: BG },
	content: { paddingBottom: 140 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 22,
		paddingTop: 18,
		paddingBottom: 14,
	},
	title: { flex: 1, color: TEXT, fontSize: 26, fontWeight: '700' },
	headerIcons: { flexDirection: 'row', alignItems: 'center' },
	headerButton: {
		width: 44,
		height: 44,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerGlyph: { color: TEXT, fontSize: 24 },
	switchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 22,
		paddingVertical: 12,
	},
	switchLabel: { flex: 1, color: TEXT, fontSize: 16 },
	empty: { alignItems: 'center', paddingTop: 120 },
	emptyTitle: { color: TEXT, fontSize: 18 },
	emptyHint: { color: MUTED, fontSize: 15, marginTop: 8 },
	group: { marginTop: 18 },
	section: {
		color: MUTED,
		fontSize: 15,
		marginBottom: 8,
		paddingHorizontal: 22,
	},
	card: {
		backgroundColor: CARD,
		borderRadius: 20,
		marginHorizontal: 16,
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 14,
		paddingHorizontal: 16,
	},
	rowDivided: { borderTopWidth: 1, borderTopColor: DIVIDER },
	rowText: { flex: 1, paddingEnd: 8 },
	code: { color: MUTED, fontSize: 13, fontWeight: '600' },
	phrase: { color: TEXT, fontSize: 16, marginTop: 4 },
	rowButton: {
		width: 40,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
	},
	edit: { color: MUTED, fontSize: 20 },
	cross: { color: RED, fontSize: 18 },
	logRow: { alignItems: 'center', paddingVertical: 26 },
	logText: { color: MUTED, fontSize: 15 },
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.7)',
		justifyContent: 'center',
		padding: 22,
	},
	dialog: { backgroundColor: '#1a1b1e', borderRadius: 20, padding: 20 },
	dialogTitle: { color: TEXT, fontSize: 19, fontWeight: '600', marginBottom: 16 },
	fieldLabel: { color: MUTED, fontSize: 13 },
	spaced: { marginTop: 16 },
	input: {
		marginTop: 6,
		backgroundColor: '#0f1012',
		borderRadius: 12,
		borderWidth: 1,
		borderColor: '#2c2e33',
		color: TEXT,
		fontSize: 16,
		paddingHorizontal: 12,
		paddingVertical: 10,
	},
	inputBad: { borderColor: RED },
	multiline: { minHeight: 92, textAlignVertical: 'top' },
	error: { color: RED, fontSize: 13, marginTop: 10 },
	confirmPhrase: { color: TEXT, fontSize: 16 },
	confirmCode: { color: MUTED, fontSize: 13, marginTop: 6 },
	buttons: { flexDirection: 'row', gap: 10, marginTop: 20 },
	button: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
	buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
	pressed: { opacity: 0.7 },
})
