/*
 * Part of Shortcuts, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { useLayoutEffect, useState } from 'react'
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
	saveSnippet,
	toggleSnippet,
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
		const rank = (key: string) => (key === '…' ? 2 : /[0-9]/.test(key) ? 0 : 1)
		const byRank = rank(a.key) - rank(b.key)
		return byRank !== 0 ? byRank : a.key.localeCompare(b.key)
	})
}

/** The circle on a row, filled with a tick when it is picked. */
function Circle({ on }: { on: boolean }) {
	return (
		<View style={[styles.circle, on ? styles.circleOn : styles.circleOff]}>
			{on ? <RNText style={styles.tick}>✓</RNText> : null}
		</View>
	)
}

/** The screen's own header, when the app gives this page one to draw into. */
function useScreenNavigation(): any {
	try {
		return (ReactNavigationNative as unknown as { useNavigation?: () => any })
			?.useNavigation?.()
	} catch {
		return undefined
	}
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()
	const navigation = useScreenNavigation()
	const [draft, setDraft] = useState<Draft | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [picking, setPicking] = useState(false)
	const [selected, setSelected] = useState<number[]>([])
	const [deleting, setDeleting] = useState(false)

	const groups = groupSnippets(settings.snippets)
	const chosen = selected.filter(index => index < settings.snippets.length)
	const allPicked =
		settings.snippets.length > 0 && chosen.length === settings.snippets.length

	const toggle = (index: number) => {
		setSelected(current =>
			current.includes(index)
				? current.filter(item => item !== index)
				: [...current, index],
		)
	}

	const toggleAll = () => {
		setSelected(allPicked ? [] : settings.snippets.map((_, index) => index))
	}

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

	const leaveSelection = () => {
		setPicking(false)
		setSelected([])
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
			setError('Enter the expanded phrase')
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

	const confirmDelete = () => {
		const list = settings.snippets.filter((_, index) => !chosen.includes(index))
		update({ snippets: list })
		toast(
			chosen.length === 1
				? 'Shortcut deleted'
				: `${chosen.length} shortcuts deleted`,
		)
		setSelected([])
		setPicking(false)
		setDeleting(false)
	}

	/** The trash starts the selection; with rows picked it asks before deleting. */
	const trash = () => {
		if (!picking) {
			setSelected([])
			setPicking(true)
			return
		}
		if (chosen.length === 0) return
		setDeleting(true)
	}

	const headerActions = () => (
		<View style={styles.headerIcons}>
			{picking ? null : (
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
			)}
			{picking && chosen.length === 0 ? null : (
				<Pressable
					onPress={trash}
					style={styles.headerButton}
					accessibilityRole="button"
					accessibilityLabel="Delete"
				>
					{TrashIcon ? (
						<TrashIcon size="sm" />
					) : (
						<RNText style={styles.headerGlyph}>🗑</RNText>
					)}
				</Pressable>
			)}
			{picking ? (
				<Pressable
					onPress={leaveSelection}
					style={styles.cancelButton}
					accessibilityRole="button"
					accessibilityLabel="Cancel"
				>
					<RNText style={styles.cancelText}>Cancel</RNText>
				</Pressable>
			) : null}
		</View>
	)

	// The actions live in the screen's header, next to the title.
	const canUseHeader = typeof navigation?.setOptions === 'function'
	useLayoutEffect(() => {
		if (!canUseHeader) return
		navigation.setOptions({
			title: picking
				? chosen.length > 0
					? `${chosen.length} selected`
					: 'Select shortcuts'
				: 'Shortcuts',
			headerRight: headerActions,
		})
	}, [canUseHeader, navigation, picking, chosen.length, settings.snippets.length])

	return (
		<View style={styles.page}>
			<ScrollView contentContainerStyle={styles.content}>
				{canUseHeader ? null : (
					<View style={styles.header}>{headerActions()}</View>
				)}

				{picking ? null : (
					<View style={styles.topCard}>
						<View style={styles.row}>
							<View style={styles.rowText}>
								<RNText style={styles.toggleTitle}>Expand inside a message</RNText>
								<RNText style={styles.toggleHint}>
									A shortcut expands even when it is part of a longer message.
								</RNText>
							</View>
							<Switch
								value={settings.expandAnywhere !== false}
								onValueChange={(value: boolean) =>
									update({ expandAnywhere: value })
								}
								trackColor={{ false: '#3f4147', true: BLUE }}
								thumbColor="#ffffff"
							/>
						</View>
					</View>
				)}

				{picking ? (
					<Pressable
						onPress={toggleAll}
						style={styles.allRow}
						accessibilityRole="button"
						accessibilityLabel="Select all"
					>
						<Circle on={allPicked} />
						<RNText style={styles.allLabel}>All</RNText>
					</Pressable>
				) : null}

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
											style={styles.rowTap}
											onPress={() => (picking ? toggle(index) : open(index))}
											accessibilityRole={picking ? 'checkbox' : 'button'}
										>
											{picking ? (
												<View style={styles.circleSlot}>
													<Circle on={chosen.includes(index)} />
												</View>
											) : null}
											<View style={styles.rowText}>
												<RNText style={styles.code}>{snippet.code}</RNText>
												<RNText style={styles.phrase} numberOfLines={2}>
													{snippet.text}
												</RNText>
											</View>
										</Pressable>
										{picking ? null : (
											<Switch
												value={snippet.on !== false}
												onValueChange={(value: boolean) =>
													toggleSnippet(index, value)
												}
												trackColor={{ false: '#3f4147', true: BLUE }}
												thumbColor="#ffffff"
											/>
										)}
									</View>
								))}
							</View>
						</View>
					))
				)}

				<Pressable
					onPress={copyLog}
					style={styles.logRow}
					accessibilityRole="button"
					accessibilityLabel="Copy log"
				>
					<RNText style={styles.logText}>Copy log</RNText>
				</Pressable>
			</ScrollView>

			{/* add or edit */}
			<Modal
				visible={draft != null}
				transparent
				animationType="fade"
				onRequestClose={close}
			>
				<View style={styles.backdrop}>
					<View style={styles.dialog}>
						<RNText style={styles.dialogTitle}>
							{draft && draft.index >= 0 ? 'Edit shortcut' : 'Add shortcut'}
						</RNText>

						<RNText style={styles.fieldLabel}>Shortcut</RNText>
						<TextInput
							value={draft?.code ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, code: value } : current,
								)
							}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, error ? styles.inputBad : null]}
						/>

						<RNText style={[styles.fieldLabel, styles.spaced]}>
							Expanded phrase
						</RNText>
						<TextInput
							value={draft?.text ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, text: value } : current,
								)
							}
							multiline
							style={[styles.input, styles.multiline]}
						/>

						{error ? <RNText style={styles.error}>{error}</RNText> : null}

						<View style={styles.buttons}>
							<Pressable
								onPress={close}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.plainText}>Cancel</RNText>
							</Pressable>
							<Pressable
								onPress={save}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.primaryText}>
									{draft && draft.index >= 0 ? 'Save' : 'Add'}
								</RNText>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>

			{/* delete the picked rows */}
			<Modal
				visible={deleting}
				transparent
				animationType="fade"
				onRequestClose={() => setDeleting(false)}
			>
				<View style={styles.backdrop}>
					<View style={styles.dialog}>
						<RNText style={styles.dialogTitle}>
							{`Delete ${chosen.length} text shortcut${chosen.length === 1 ? '' : 's'}?`}
						</RNText>
						<View style={styles.buttons}>
							<Pressable
								onPress={() => setDeleting(false)}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.plainText}>Cancel</RNText>
							</Pressable>
							<Pressable
								onPress={confirmDelete}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									pressed && styles.pressed,
								]}
							>
								<RNText style={styles.deleteText}>Delete</RNText>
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
		justifyContent: 'flex-end',
		paddingHorizontal: 18,
		paddingTop: 14,
		paddingBottom: 4,
	},
	headerIcons: { flexDirection: 'row', alignItems: 'center' },
	headerButton: {
		width: 42,
		height: 42,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerGlyph: { color: TEXT, fontSize: 22 },
	cancelButton: {
		height: 42,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 10,
	},
	cancelText: { color: TEXT, fontSize: 16 },
	topCard: {
		backgroundColor: CARD,
		borderRadius: 20,
		marginHorizontal: 14,
		marginTop: 10,
		overflow: 'hidden',
	},
	toggleTitle: { color: TEXT, fontSize: 16 },
	toggleHint: { color: MUTED, fontSize: 13, marginTop: 4 },
	allRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 22,
		paddingTop: 8,
		paddingBottom: 2,
	},
	allLabel: { color: MUTED, fontSize: 13, marginStart: 8 },
	circle: {
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: 'center',
		justifyContent: 'center',
	},
	circleOff: { borderWidth: 2, borderColor: '#5a5d63' },
	circleOn: { backgroundColor: BLUE },
	tick: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
	circleSlot: { marginEnd: 12 },
	empty: { alignItems: 'center', paddingTop: 110 },
	emptyTitle: { color: TEXT, fontSize: 18 },
	emptyHint: { color: MUTED, fontSize: 15, marginTop: 8 },
	group: { marginTop: 14 },
	section: { color: MUTED, fontSize: 14, marginBottom: 6, paddingHorizontal: 22 },
	card: {
		backgroundColor: CARD,
		borderRadius: 20,
		marginHorizontal: 14,
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 14,
		paddingHorizontal: 16,
	},
	rowDivided: { borderTopWidth: 1, borderTopColor: DIVIDER },
	rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center' },
	rowText: { flex: 1 },
	code: { color: MUTED, fontSize: 13, fontWeight: '600' },
	phrase: { color: TEXT, fontSize: 16, marginTop: 4 },
	logRow: {
		alignItems: 'center',
		marginTop: 28,
		paddingVertical: 14,
		marginHorizontal: 14,
		borderRadius: 16,
		backgroundColor: '#141518',
	},
	logText: { color: MUTED, fontSize: 15, fontWeight: '600' },
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.7)',
		justifyContent: 'center',
		padding: 20,
	},
	dialog: { backgroundColor: '#1a1b1e', borderRadius: 24, padding: 20 },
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
	buttons: { flexDirection: 'row', gap: 10, marginTop: 20 },
	button: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
	plainText: { color: TEXT, fontSize: 16, fontWeight: '600' },
	primaryText: { color: TEXT, fontSize: 16, fontWeight: '600' },
	deleteText: { color: RED, fontSize: 16, fontWeight: '600' },
	pressed: { opacity: 0.6 },
})
