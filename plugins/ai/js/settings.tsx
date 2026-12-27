/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's own page: which service answers, the key for it, the model, the
 * language of the answer and how much of the chat goes with the message. Copy
 * log and Reload sit at the bottom, the way the other plugins keep them.
 */
import Page from '@valenced/components/Page'
import { useEffect, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import { copyLog, log, noteError } from './log'
import { listModels, PROVIDER_LABELS, PROVIDER_NOTES } from './providers'
import { bind, currentModel, settings, update, useSettings } from './store'
import { palette, metrics } from './theme'
import type { Context, Language, Provider } from './store'
import type { PluginApi } from '@valenced/plugins/types'

const VERSION = '1.0.2'

const LANGUAGES: Array<[Language, string]> = [
	['auto', 'Auto'],
	['en', 'English'],
	['ar', 'Arabic'],
]

const CONTEXTS: Array<[Context, string]> = [
	['message', 'The message'],
	['above', '3 above it'],
]

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: ReturnType<typeof settings> }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()
	const [screen, setScreen] = useState<'main' | 'models'>('main')
	const [editing, setEditing] = useState(false)
	const [keyDraft, setKeyDraft] = useState('')
	const [note, setNote] = useState('')

	if (screen === 'models') {
		return (
			<ModelsScreen
				provider={current.provider}
				keyText={current.apiKey}
				accountId={current.accountId}
				chosen={currentModel()}
				onPick={model => {
					update({ models: { ...current.models, [current.provider]: model } })
					log(`model set to ${model}`)
					setScreen('main')
				}}
				onBack={() => setScreen('main')}
			/>
		)
	}

	const masked = current.apiKey
		? `${current.apiKey.slice(0, 4)}${'•'.repeat(Math.min(16, Math.max(6, current.apiKey.length - 4)))}`
		: ''

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<View style={[styles.card, styles.intro]}>
						<Text style={styles.label}>Ask AI about a message</Text>
						<Text style={styles.hint}>
							The AI row above your DMs opens the chat. The sparkle beside a message
							box opens it with the message you replied to, or what you typed, as the
							first thing to answer.
						</Text>
					</View>

					<View style={styles.card}>
						<Text style={styles.label}>Provider</Text>
						<View style={styles.pills}>
							{PROVIDER_LABELS.map(([value, label]) => (
								<Pressable
									key={value}
									style={[styles.pill, current.provider === value ? styles.pillOn : null]}
									onPress={() => {
										update({ provider: value })
										log(`provider set to ${value}`)
									}}
								>
									<Text
										style={[
											styles.pillText,
											current.provider === value ? styles.pillTextOn : null,
										]}
									>
										{label}
									</Text>
								</Pressable>
							))}
						</View>
						<Text style={styles.hint}>{PROVIDER_NOTES[current.provider]}</Text>
					</View>

					<View style={styles.card}>
						<Text style={styles.label}>API key</Text>
						{editing ? (
							<>
								<TextInput
									style={styles.input}
									value={keyDraft}
									onChangeText={setKeyDraft}
									placeholder="Paste the key"
									placeholderTextColor={palette.dim}
									autoCapitalize="none"
									autoCorrect={false}
									secureTextEntry
								/>
								<View style={styles.row}>
									<Pressable
										style={[styles.button, styles.primary]}
										onPress={() => {
											const key = keyDraft.trim()
											update({ apiKey: key })
											log(key ? 'key saved' : 'key cleared')
											setEditing(false)
											setKeyDraft('')
										}}
									>
										<Text style={styles.primaryText}>Save</Text>
									</Pressable>
									<Pressable
										style={styles.button}
										onPress={() => {
											setEditing(false)
											setKeyDraft('')
										}}
									>
										<Text style={styles.buttonText}>Cancel</Text>
									</Pressable>
								</View>
							</>
						) : (
							<View style={styles.field}>
								<Text style={styles.fieldText} numberOfLines={1}>
									{masked || 'No key yet'}
								</Text>
								<Pressable
									style={styles.set}
									onPress={() => {
										setKeyDraft(current.apiKey)
										setEditing(true)
									}}
								>
									<Text style={styles.setText}>{current.apiKey ? 'Change' : 'Set'}</Text>
								</Pressable>
							</View>
						)}
						<Text style={styles.hint}>
							Saved on this phone only, and sent to nobody but the provider above.
						</Text>
					</View>

					{current.provider === 'cloudflare' ? (
						<View style={styles.card}>
							<Text style={styles.label}>Account ID</Text>
							<TextInput
								style={styles.input}
								value={current.accountId}
								onChangeText={value => update({ accountId: value.trim() })}
								placeholder="The account ID from the Workers AI page"
								placeholderTextColor={palette.dim}
								autoCapitalize="none"
								autoCorrect={false}
							/>
							<Text style={styles.hint}>
								Workers AI takes the account ID with the token, both from the
								Cloudflare dashboard.
							</Text>
						</View>
					) : null}

					<Pressable style={styles.card} onPress={() => setScreen('models')}>
						<View style={styles.row}>
							<Text style={styles.label}>Model</Text>
							<View style={styles.spacer} />
							<Text style={styles.value} numberOfLines={1}>
								{currentModel()}
							</Text>
							<Text style={styles.chevron}>›</Text>
						</View>
						<Text style={styles.hint}>Tap to pick from the models this key can use.</Text>
					</Pressable>

					<View style={styles.card}>
						<Text style={styles.label}>Answer language</Text>
						<View style={styles.pills}>
							{LANGUAGES.map(([value, label]) => (
								<Pressable
									key={value}
									style={[styles.pill, current.language === value ? styles.pillOn : null]}
									onPress={() => update({ language: value })}
								>
									<Text
										style={[
											styles.pillText,
											current.language === value ? styles.pillTextOn : null,
										]}
									>
										{label}
									</Text>
								</Pressable>
							))}
						</View>
						<Text style={styles.hint}>
							Auto answers in the language of the message it is given.
						</Text>
					</View>

					<View style={styles.card}>
						<Text style={styles.label}>Context</Text>
						<View style={styles.pills}>
							{CONTEXTS.map(([value, label]) => (
								<Pressable
									key={value}
									style={[styles.pill, current.context === value ? styles.pillOn : null]}
									onPress={() => update({ context: value })}
								>
									<Text
										style={[
											styles.pillText,
											current.context === value ? styles.pillTextOn : null,
										]}
									>
										{label}
									</Text>
								</Pressable>
							))}
						</View>
						<Text style={styles.hint}>
							How much of the chat goes with the message, so the answer knows what it
							is about.
						</Text>
					</View>

					<View style={styles.card}>
						<Text style={styles.label}>DM list</Text>
						<View style={styles.pills}>
							{[
								[true, 'On'],
								[false, 'Off'],
							].map(([value, label]) => (
								<Pressable
									key={String(label)}
									style={[styles.pill, current.dmRow === value ? styles.pillOn : null]}
									onPress={() => update({ dmRow: value as boolean })}
								>
									<Text
										style={[
											styles.pillText,
											current.dmRow === value ? styles.pillTextOn : null,
										]}
									>
										{label as string}
									</Text>
								</Pressable>
							))}
						</View>
						<Text style={styles.hint}>
							An AI row above your DMs, like a chat of its own. Off keeps only the
							sparkle in a chat.
						</Text>
					</View>

					<View style={styles.card}>
						<Pressable
							style={styles.row}
							onPress={() => {
								const problem = copyLog()
								setNote(problem ?? 'Copied to the clipboard.')
							}}
						>
							<Text style={styles.label}>Copy log</Text>
							<View style={styles.spacer} />
							<Text style={styles.value}>The last lines, for a bug</Text>
						</Pressable>
						<Pressable style={styles.row} onPress={() => setNote(reload())}>
							<Text style={styles.label}>Reload</Text>
							<View style={styles.spacer} />
							<Text style={styles.value}>Restarts the app</Text>
						</Pressable>
						{note ? <Text style={styles.hint}>{note}</Text> : null}
					</View>

					<Text style={styles.footer}>By Z3EM_EGY · {VERSION}</Text>
				</View>
			</ScrollView>
		</Page>
	)
}

function ModelsScreen({
	provider,
	keyText,
	accountId,
	chosen,
	onPick,
	onBack,
}: {
	provider: Provider
	keyText: string
	accountId: string
	chosen: string
	onPick: (model: string) => void
	onBack: () => void
}) {
	const [models, setModels] = useState<string[]>([])
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
	const [error, setError] = useState('')
	const [attempt, setAttempt] = useState(0)

	useEffect(() => {
		let live = true
		setStatus('loading')
		setError('')
		if (!keyText.trim() && provider !== 'openrouter') {
			setStatus('error')
			setError('Add a key first, then the models appear here.')
			return () => {
				live = false
			}
		}
		listModels(provider, keyText, accountId)
			.then(found => {
				if (!live) return
				setModels(found)
				setStatus('ready')
				log(`models: ${found.length} for ${provider}`)
			})
			.catch(failure => {
				if (!live) return
				noteError('models', failure)
				setError((failure as Error)?.message || 'Could not read the model list.')
				setStatus('error')
			})
		return () => {
			live = false
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [provider, keyText, accountId, attempt])

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<Pressable style={styles.back} onPress={onBack}>
						<Text style={styles.backText}>‹ AI</Text>
					</Pressable>

					<View style={styles.row}>
						<Text style={styles.title}>Models</Text>
						<View style={styles.spacer} />
						<Pressable style={styles.button} onPress={() => setAttempt(n => n + 1)}>
							<Text style={styles.buttonText}>Refresh</Text>
						</Pressable>
					</View>

					{status === 'loading' ? <Text style={styles.hint}>Reading the list…</Text> : null}
					{status === 'error' ? <Text style={styles.error}>{error}</Text> : null}

					{models.map(model => (
						<Pressable
							key={model}
							style={styles.modelRow}
							onPress={() => onPick(model)}
						>
							<Text
								style={[styles.modelName, model === chosen ? styles.modelOn : null]}
								numberOfLines={1}
							>
								{model}
							</Text>
							{model === chosen ? <Text style={styles.check}>✓</Text> : null}
						</Pressable>
					))}
				</View>
			</ScrollView>
		</Page>
	)
}

/** Reloads the app. Returns what to tell him. */
function reload(): string {
	try {
		const native = (valenced as any)?.discord?.native
		const updater =
			native?.BundleUpdaterManager ??
			native?.nativeModules?.BundleUpdaterManager ??
			native?.default?.BundleUpdaterManager
		if (typeof updater?.reload === 'function') {
			updater.reload()
			return 'Asked the app to reload.'
		}
		log('no reload the plugin can reach')
		return 'This build has no reload the plugin can reach. Close the app from the recents list and open it again.'
	} catch (error) {
		noteError('reload', error)
		return 'Reload failed.'
	}
}

const styles = StyleSheet.create({
	page: { padding: 14, gap: 14, paddingBottom: 40 },
	card: {
		backgroundColor: palette.card,
		borderRadius: metrics.radius,
		padding: 15,
		gap: 11,
	},
	intro: { backgroundColor: 'rgba(88, 101, 242, 0.12)' },
	label: { color: palette.text, fontSize: 14, fontWeight: '700' },
	title: { color: palette.strong, fontSize: 20, fontWeight: '700' },
	hint: { color: palette.muted, fontSize: 12, lineHeight: 18 },
	value: { color: palette.muted, fontSize: 12, maxWidth: '70%' },
	error: { color: palette.danger, fontSize: 12, lineHeight: 18 },
	row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	spacer: { flex: 1 },
	chevron: { color: palette.muted, fontSize: 18 },
	pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
	pill: {
		flexBasis: '30%',
		flexGrow: 1,
		paddingVertical: 9,
		borderRadius: 10,
		backgroundColor: 'rgba(255,255,255,0.08)',
		alignItems: 'center',
	},
	pillOn: { backgroundColor: palette.accent },
	pillText: { color: palette.body, fontSize: 13, fontWeight: '600' },
	pillTextOn: { color: '#ffffff' },
	field: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		backgroundColor: 'rgba(255,255,255,0.08)',
		borderRadius: 10,
		paddingVertical: 9,
		paddingHorizontal: 12,
	},
	fieldText: { flex: 1, color: palette.text, fontSize: 14 },
	set: {
		backgroundColor: 'rgba(255,255,255,0.14)',
		borderRadius: 8,
		paddingVertical: 5,
		paddingHorizontal: 11,
	},
	setText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
	input: {
		backgroundColor: 'rgba(255,255,255,0.08)',
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 9,
		color: palette.text,
		fontSize: 14,
	},
	button: {
		backgroundColor: 'rgba(255,255,255,0.10)',
		borderRadius: 10,
		paddingVertical: 8,
		paddingHorizontal: 14,
	},
	primary: { backgroundColor: palette.accent },
	buttonText: { color: palette.text, fontSize: 13, fontWeight: '700' },
	primaryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
	footer: { color: palette.dim, fontSize: 12, textAlign: 'center' },
	back: { paddingVertical: 4 },
	backText: { color: palette.text, fontSize: 14, fontWeight: '600' },
	modelRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingVertical: 12,
		paddingHorizontal: 12,
		backgroundColor: palette.card,
		borderRadius: 10,
	},
	modelName: { flex: 1, color: palette.body, fontSize: 13 },
	modelOn: { color: palette.strong, fontWeight: '700' },
	check: { color: palette.accent, fontSize: 14, fontWeight: '700' },
})
