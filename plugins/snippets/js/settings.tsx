/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import {
	Modal,
	Pressable,
	StyleSheet,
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
import type { Settings } from './store'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

interface Draft {
	/** The snippet being edited, or -1 for a new one. */
	index: number
	code: string
	text: string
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
			setError('اكتب الاختصار الأول')
			return
		}
		if (!text) {
			setError('اكتب الكلمة كاملة')
			return
		}
		if (isTaken(code, draft.index)) {
			setError('الاختصار ده مستخدم قبل كده — جرّب اختصار تاني.')
			return
		}
		saveSnippet(draft.index, { code, text })
		toast(draft.index >= 0 ? 'الاختصار اتعدل' : 'الاختصار اتضاف')
		close()
	}

	const confirmRemove = () => {
		if (removing == null) return
		removeSnippet(removing)
		toast('الاختصار اتمسح')
		setRemoving(null)
	}

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={<TableRowAssetIcon name="TextIcon" />}
						label="الاختصارات"
						subLabel="لما تكتب الاختصار ومسافة، بيتحول للكلمة كاملة في مكانه."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					{settings.snippets.map((snippet, index) => (
						<View key={`${snippet.code}-${index}`} style={styles.row}>
							<Pressable
								style={styles.rowText}
								onPress={() => open(index)}
								accessibilityRole="button"
							>
								<RNText style={styles.phrase} numberOfLines={2}>
									{snippet.text}
								</RNText>
								<RNText style={styles.code}>{snippet.code}</RNText>
							</Pressable>
							<Pressable
								style={styles.iconButton}
								onPress={() => open(index)}
								accessibilityRole="button"
								accessibilityLabel="تعديل"
							>
								<RNText style={styles.edit}>✎</RNText>
							</Pressable>
							<Pressable
								style={styles.iconButton}
								onPress={() => setRemoving(index)}
								accessibilityRole="button"
								accessibilityLabel="حذف"
							>
								<RNText style={styles.cross}>✕</RNText>
							</Pressable>
						</View>
					))}
					<TableRow
						icon={<TableRowAssetIcon name="TextIcon" />}
						label="إضافة اختصار"
						subLabel="الكلمة كاملة والاختصار بتاعها"
						onPress={() => open(-1)}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="نسخ السجل"
						subLabel="بيحط آخر سطور البلجن في الكليبورد"
						onPress={copyLog}
					/>
				</TableRowGroup>
			</Stack>

			<Modal
				visible={draft != null}
				transparent
				animationType="fade"
				onRequestClose={close}
			>
				<View style={styles.backdrop}>
					<View style={styles.card}>
						<View style={styles.title}>
							<Design.Text variant="text-md/semibold" color="text-strong">
								{draft && draft.index >= 0 ? 'تعديل اختصار' : 'اختصار جديد'}
							</Design.Text>
						</View>

						<Design.Text variant="text-xs/medium" color="text-muted">
							الاختصار
						</Design.Text>
						<TextInput
							value={draft?.code ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, code: value } : current,
								)
							}
							placeholder="slm"
							placeholderTextColor="#8a8f98"
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, error ? styles.inputBad : null]}
						/>

						<View style={styles.gap} />
						<Design.Text variant="text-xs/medium" color="text-muted">
							الكلمة كاملة
						</Design.Text>
						<TextInput
							value={draft?.text ?? ''}
							onChangeText={(value: string) =>
								setDraft(current =>
									current ? { ...current, text: value } : current,
								)
							}
							placeholder="السلام عليكم ورحمة الله وبركاته"
							placeholderTextColor="#8a8f98"
							multiline
							style={[styles.input, styles.multiline]}
						/>

						{error ? (
							<View style={styles.errorRow}>
								<RNText style={styles.errorText}>{error}</RNText>
							</View>
						) : null}

						<View style={styles.buttons}>
							<Pressable
								onPress={save}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									styles.primary,
									pressed && styles.pressed,
								]}
							>
								<Design.Text variant="text-md/semibold" color="text-strong">
									حفظ
								</Design.Text>
							</Pressable>
							<Pressable
								onPress={close}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									styles.plain,
									pressed && styles.pressed,
								]}
							>
								<Design.Text variant="text-md/medium" color="text-muted">
									إلغاء
								</Design.Text>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>

			<Modal
				visible={removing != null}
				transparent
				animationType="fade"
				onRequestClose={() => setRemoving(null)}
			>
				<View style={styles.backdrop}>
					<View style={styles.card}>
						<View style={styles.title}>
							<Design.Text variant="text-md/semibold" color="text-strong">
								تحذف الاختصار ده؟
							</Design.Text>
						</View>
						{removing != null ? (
							<View style={styles.confirmBody}>
								<RNText style={styles.phrase} numberOfLines={3}>
									{settings.snippets[removing]?.text ?? ''}
								</RNText>
								<RNText style={styles.code}>
									{settings.snippets[removing]?.code ?? ''}
								</RNText>
							</View>
						) : null}
						<View style={styles.buttons}>
							<Pressable
								onPress={confirmRemove}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									styles.danger,
									pressed && styles.pressed,
								]}
							>
								<Design.Text variant="text-md/semibold" color="text-strong">
									حذف
								</Design.Text>
							</Pressable>
							<Pressable
								onPress={() => setRemoving(null)}
								style={({ pressed }: { pressed: boolean }) => [
									styles.button,
									styles.plain,
									pressed && styles.pressed,
								]}
							>
								<Design.Text variant="text-md/medium" color="text-muted">
									إلغاء
								</Design.Text>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>
		</Page>
	)
}

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: '#2b2d31',
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: '#3f4147',
		paddingVertical: 12,
		paddingHorizontal: 12,
	},
	rowText: { flex: 1, alignItems: 'flex-end', paddingEnd: 8 },
	phrase: { color: '#f2f3f5', fontSize: 15, textAlign: 'right' },
	code: { color: '#b5bac1', fontSize: 13, marginTop: 3, textAlign: 'right' },
	iconButton: {
		width: 40,
		height: 40,
		borderRadius: 20,
		alignItems: 'center',
		justifyContent: 'center',
	},
	edit: { color: '#b5bac1', fontSize: 20 },
	cross: { color: '#f23f43', fontSize: 18 },
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.6)',
		justifyContent: 'center',
		padding: 20,
	},
	card: { backgroundColor: '#2b2d31', borderRadius: 18, padding: 18 },
	title: { marginBottom: 14, alignItems: 'flex-end' },
	confirmBody: { alignItems: 'flex-end', marginBottom: 6 },
	gap: { height: 14 },
	input: {
		marginTop: 6,
		backgroundColor: '#1e1f22',
		borderRadius: 10,
		borderWidth: 1,
		borderColor: '#3f4147',
		color: '#f2f3f5',
		fontSize: 16,
		paddingHorizontal: 12,
		paddingVertical: 10,
		textAlign: 'right',
	},
	inputBad: { borderColor: '#f23f43' },
	multiline: { minHeight: 90, textAlignVertical: 'top' },
	errorRow: { marginTop: 10, alignItems: 'flex-end' },
	errorText: { color: '#f23f43', fontSize: 13 },
	buttons: { flexDirection: 'row', gap: 10, marginTop: 16 },
	button: { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
	primary: { backgroundColor: '#5865f2' },
	danger: { backgroundColor: '#f23f43' },
	plain: { backgroundColor: '#3f4147' },
	pressed: { opacity: 0.7 },
})
