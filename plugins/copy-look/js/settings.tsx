/**
 * The plugin's own page: a name search over the people Discord already holds on
 * this phone, and a Copy button per result that opens the same sheet the
 * profile button opens.
 *
 * The page is drawn in Onyx whatever theme the app is on.
 */

import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useState } from 'react'
import {
	Image,
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	TextInput,
	View,
} from 'react-native'
import { runLog } from './apply'
import { DefaultSettings, save, type Settings } from './state'
import type { PluginApi } from '@valenced/plugins/types'
import { avatarUrl, currentUserId, knownUsers } from './look'
import { CopySheetModal } from './sheet'
import { palette } from './theme'

type Any = Record<string, any>

function text(value: unknown): string {
	return typeof value === 'string' ? value : ''
}

function nameOf(user: Any): string {
	return text(user.globalName ?? user.global_name) || text(user.username)
}

function matches(user: Any, needle: string): boolean {
	const username = text(user.username).toLowerCase()
	const global = text(user.globalName ?? user.global_name).toLowerCase()
	return username.includes(needle) || global.includes(needle)
}

function rank(user: Any, needle: string): number {
	const username = text(user.username).toLowerCase()
	const global = text(user.globalName ?? user.global_name).toLowerCase()
	if (username === needle || global === needle) return 0
	if (username.startsWith(needle) || global.startsWith(needle)) return 1
	return 2
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	const settings: Settings = { ...DefaultSettings, ...api.jsonStorage.use() }
	const [query, setQuery] = useState('')
	const [submitted, setSubmitted] = useState('')
	const [target, setTarget] = useState<string | null>(null)

	const needle = (submitted || query).trim().replace(/^@/, '').toLowerCase()
	const me = currentUserId()

	const results =
		needle.length === 0
			? []
			: knownUsers()
					.filter(user => typeof user?.id === 'string' && user.id !== me)
					.filter(user => matches(user, needle))
					.sort((left, right) => {
						const byRank = rank(left, needle) - rank(right, needle)
						if (byRank !== 0) return byRank
						return nameOf(left).localeCompare(nameOf(right))
					})
					.slice(0, 12)

	return (
		<ScrollView
			style={styles.page}
			contentContainerStyle={styles.body}
			keyboardShouldPersistTaps="handled"
		>
				<Text style={styles.lead}>
					Type a username, or open anyone profile and tap the button
				</Text>

				<View style={styles.settingRow}>
					<View style={styles.settingText}>
						<Text style={styles.settingLabel}>Clear a part you do not own</Text>
						<Text style={styles.settingNote}>
							When Discord refuses a decoration, nameplate, effect or frame, your
							own one is cleared instead of being left next to the copied look.
						</Text>
					</View>
					<Switch
						value={settings.clearUnowned}
						onValueChange={value => save({ clearUnowned: value })}
						trackColor={{ false: palette.off, true: palette.accent }}
						thumbColor={palette.onAccent}
					/>
				</View>

				<View style={styles.logRow}>
					<Pressable
						onPress={() => {
							const body =
								runLog.length > 0 ? runLog.join('\n') : 'Copy Look: no run yet.'
							try {
								Clipboard.setString(body)
								ToastActionCreators.open('com.z3em99.copy-look.log', {
									text: runLog.length > 0 ? 'Log copied' : 'Nothing run yet',
								})
							} catch {
								// Nothing to copy from.
							}
						}}
						style={({ pressed }) => [styles.logButton, pressed && styles.pressed]}
						accessibilityRole="button"
						accessibilityLabel="Copy log"
					>
						<Text style={styles.logText}>Copy log</Text>
					</Pressable>
					<Text style={styles.logHint}>
						{runLog.length > 0
							? `${runLog.length} lines from the last run`
							: 'no run yet'}
					</Text>
				</View>

				<View style={styles.search}>
					<View style={styles.glass} />
					<TextInput
						value={query}
						onChangeText={value => {
							setQuery(value)
							setSubmitted('')
						}}
						onSubmitEditing={() => setSubmitted(query)}
						placeholder="@someone"
						placeholderTextColor={palette.muted}
						style={styles.input}
						autoCapitalize="none"
						autoCorrect={false}
						returnKeyType="search"
					/>
					<Pressable
						onPress={() => setSubmitted(query)}
						style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}
						accessibilityRole="button"
						accessibilityLabel="Search"
					>
						<Text style={styles.searchButtonText}>Search</Text>
					</Pressable>
				</View>

				<Text style={styles.sectionLabel}>Results</Text>

				{results.length === 0 ? (
					<Text style={styles.empty}>
						{needle.length === 0
							? 'Searches the people Discord already holds on this phone: friends, server members and DMs.'
							: 'No one on this phone matches that. Open their profile and use the Copy look button instead.'}
					</Text>
				) : (
					results.map(user => (
						<ResultRow key={user.id} user={user} onCopy={() => setTarget(user.id)} />
					))
				)}

				<Text style={styles.footnote}>
					Nothing is applied until you press Apply in the sheet.
				</Text>

				<View style={styles.card}>
					<Text style={styles.cardTitle}>Or from anywhere in the app</Text>
					<Text style={styles.cardBody}>
						Open a profile, tap Copy look next to the name, and the sheet opens
						with that person already loaded.
					</Text>
				</View>

				<CopySheetModal userId={target} onClose={() => setTarget(null)} />
		</ScrollView>
	)
}

function ResultRow({ user, onCopy }: { user: Any; onCopy: () => void }) {
	const avatar = avatarUrl(user.id, user.avatar, 96)
	const tag = text(user.primaryGuild?.tag ?? user.primary_guild?.tag)

	return (
		<Pressable
			onPress={onCopy}
			style={({ pressed }) => [styles.result, pressed && styles.pressed]}
			accessibilityRole="button"
			accessibilityLabel={`Copy look from ${nameOf(user)}`}
		>
			{avatar ? (
				<Image source={{ uri: avatar }} style={styles.avatar} />
			) : (
				<View style={[styles.avatar, styles.avatarEmpty]}>
					<Text style={styles.avatarLetter}>
						{nameOf(user).slice(0, 1).toUpperCase()}
					</Text>
				</View>
			)}

			<View style={styles.resultText}>
				<Text style={styles.resultName} numberOfLines={1}>
					{nameOf(user)}
				</Text>
				<Text style={styles.resultHandle} numberOfLines={1}>
					{`@${text(user.username)}`}
				</Text>
			</View>

			{tag ? (
				<View style={styles.tag}>
					<Text style={styles.tagText}>{tag}</Text>
				</View>
			) : null}

			<View style={styles.copyButton}>
				<Text style={styles.copyText}>Copy</Text>
			</View>
		</Pressable>
	)
}

const styles = StyleSheet.create({
	page: {
		flex: 1,
		backgroundColor: palette.bg,
		marginHorizontal: -16,
		marginTop: -8,
		marginBottom: -16,
	},
	body: { padding: 16, paddingBottom: 40 },
	lead: { color: palette.muted, fontSize: 13, marginBottom: 10 },
	settingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: palette.row,
		borderRadius: 14,
		padding: 12,
		marginBottom: 12,
	},
	settingText: { flex: 1, paddingRight: 12 },
	settingLabel: { color: palette.strong, fontSize: 14, fontWeight: '600' },
	settingNote: { color: palette.muted, fontSize: 11, lineHeight: 16, marginTop: 3 },
	logRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginBottom: 14,
	},
	logHint: { color: palette.muted, fontSize: 11 },
	logButton: {
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 6,
	},
	logText: { color: palette.text, fontSize: 12, fontWeight: '600' },
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 14,
		paddingLeft: 14,
		paddingRight: 6,
		height: 52,
	},
	glass: {
		width: 12,
		height: 12,
		borderRadius: 6,
		borderWidth: 1.5,
		borderColor: palette.muted,
		marginRight: 10,
	},
	input: {
		flex: 1,
		color: palette.strong,
		fontSize: 15,
		padding: 0,
	},
	searchButton: {
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 10,
		paddingHorizontal: 14,
		paddingVertical: 8,
	},
	searchButtonText: { color: palette.accent, fontSize: 13, fontWeight: '600' },
	pressed: { opacity: 0.7 },
	sectionLabel: {
		color: palette.muted,
		fontSize: 12,
		fontWeight: '600',
		marginTop: 18,
		marginBottom: 8,
	},
	empty: { color: palette.dim, fontSize: 12, lineHeight: 17 },
	result: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: palette.row,
		borderRadius: 14,
		padding: 10,
		marginBottom: 8,
	},
	avatar: { width: 42, height: 42, borderRadius: 21 },
	avatarEmpty: {
		backgroundColor: palette.off,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarLetter: { color: palette.text, fontSize: 16, fontWeight: '700' },
	resultText: { flex: 1, paddingHorizontal: 10 },
	resultName: { color: palette.strong, fontSize: 15, fontWeight: '600' },
	resultHandle: { color: palette.muted, fontSize: 12, marginTop: 2 },
	tag: {
		backgroundColor: palette.off,
		borderRadius: 6,
		paddingHorizontal: 7,
		paddingVertical: 3,
		marginRight: 8,
	},
	tagText: { color: palette.text, fontSize: 11, fontWeight: '700' },
	copyButton: {
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 9,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	copyText: { color: palette.accent, fontSize: 13, fontWeight: '600' },
	footnote: { color: palette.muted, fontSize: 12, marginTop: 14 },
	card: {
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 14,
		padding: 14,
		marginTop: 18,
	},
	cardTitle: { color: palette.strong, fontSize: 14, fontWeight: '600' },
	cardBody: { color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
})
