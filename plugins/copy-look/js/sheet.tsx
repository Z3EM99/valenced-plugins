/**
 * The sheet that does the copying.
 *
 * It opens from the Copy look button on a profile, or from the plugin page.
 * Everything on it is a preview until Apply is pressed: the sheet only reads,
 * and Apply is the single place that writes to the account.
 */

import { ToastActionCreators } from '@valenced/discord/actions'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { useEffect, useState } from 'react'
import {
	ActivityIndicator,
	Image,
	Linking,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	View,
} from 'react-native'
import { applyLook, type Choices, type Step, rowLabels } from './apply'
import {
	avatarUrl,
	bannerUrl,
	type GuildState,
	type Look,
	loadLook,
	resolveGuild,
} from './look'
import { hex, palette } from './theme'

function openGuild(guildId: string) {
	try {
		const found = lookupModule(withProps('transitionToGuild'))[0] as
			| { transitionToGuild?: (id: string) => void }
			| undefined
		found?.transitionToGuild?.(guildId)
	} catch {
		// Navigation is a convenience; the sheet already says where the tag is from.
	}
}

function openUrl(url: string) {
	try {
		void Linking.openURL(url)
	} catch {
		// Nothing to do if the phone refuses the link.
	}
}

/**
 * The sheet on its own screen layer, so it covers the profile it was opened
 * from and the app behind it.
 */
export function CopySheetModal({
	userId,
	onClose,
}: {
	userId: string | null
	onClose: () => void
}) {
	return (
		<Modal
			visible={userId != null}
			transparent
			animationType="slide"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			{userId ? <CopySheet userId={userId} onClose={onClose} /> : null}
		</Modal>
	)
}

export default function CopySheet({
	userId,
	onClose,
}: {
	userId: string
	onClose: () => void
}) {
	const [look, setLook] = useState<Look | null>(null)
	const [guild, setGuild] = useState<GuildState | null>(null)
	const [busy, setBusy] = useState(false)
	const [steps, setSteps] = useState<Step[] | null>(null)
	const [choices, setChoices] = useState<Choices>({
		avatar: false,
		banner: false,
		colour: false,
		decoration: false,
		effect: false,
		nameplate: false,
		tag: false,
		frame: false,
	})

	useEffect(() => {
		let alive = true
		void (async () => {
			const loaded = await loadLook(userId)
			if (!alive) return
			setLook(loaded)
			setChoices({
				avatar: Boolean(loaded.avatarHash),
				banner: Boolean(loaded.bannerHash),
				colour:
					typeof loaded.accentColor === 'number' ||
					Boolean(loaded.themeColors?.length),
				decoration: Boolean(loaded.decorationSkuId),
				effect: Boolean(loaded.effectSkuId),
				nameplate: Boolean(loaded.nameplateSkuId),
				tag: false,
				frame: Boolean(loaded.frameSkuId),
			})

			if (loaded.guild) {
				const resolved = await resolveGuild(loaded.guild.guildId)
				if (!alive) return
				setGuild(resolved)
				if (resolved.state === 'member') {
					setChoices(previous => ({ ...previous, tag: true }))
				}
			}
		})()
		return () => {
			alive = false
		}
	}, [userId])

	const apply = async () => {
		if (!look || busy) return
		setBusy(true)
		setSteps(null)
		try {
			const result = await applyLook(look, choices)
			setSteps(result)
			const failed = result.filter(step => !step.ok).length
			try {
				ToastActionCreators.open('com.z3em99.copy-look.result', {
					text:
						failed === 0
							? 'Look copied to your profile'
							: `${failed} part${failed === 1 ? '' : 's'} could not be copied`,
				})
			} catch {
				// The result list under the button already says it.
			}
		} catch (error) {
			setSteps([
				{
					label: 'Copy',
					ok: false,
					note: error instanceof Error ? error.message : String(error),
				},
			])
		} finally {
			setBusy(false)
		}
	}

	if (!look) {
		return (
			<View style={styles.backdrop}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
				<View style={styles.sheet}>
					<View style={styles.handle} />
					<View style={styles.loading}>
						<ActivityIndicator color={palette.accent} />
						<Text style={styles.loadingText}>Reading the profile</Text>
					</View>
				</View>
			</View>
		)
	}

	const banner = bannerUrl(look.userId, look.bannerHash, 600)
	const avatar = avatarUrl(look.userId, look.avatarHash, 160)
	const accent = hex(look.accentColor)

	const rows: {
		key: keyof Choices
		label: string
		available: boolean
		note?: string
	}[] = [
		{
			key: 'avatar',
			label: rowLabels.avatar,
			available: Boolean(look.avatarHash),
			note: look.avatarHash ? undefined : 'not set on this profile',
		},
		{
			key: 'banner',
			label: rowLabels.banner,
			available: Boolean(look.bannerHash),
			note: look.bannerHash ? undefined : 'not set on this profile',
		},
		{
			key: 'colour',
			label: rowLabels.colour,
			available:
				typeof look.accentColor === 'number' || Boolean(look.themeColors?.length),
			note:
				typeof look.accentColor === 'number' || look.themeColors?.length
					? undefined
					: 'not set on this profile',
		},
		{
			key: 'decoration',
			label: rowLabels.decoration,
			available: Boolean(look.decorationSkuId),
			note: look.decorationSkuId ? undefined : 'none on this profile',
		},
		{
			key: 'effect',
			label: rowLabels.effect,
			available: Boolean(look.effectSkuId),
			note: look.effectSkuId ? undefined : 'none on this profile',
		},
		{
			key: 'nameplate',
			label: rowLabels.nameplate,
			available: Boolean(look.nameplateSkuId),
			note: look.nameplateSkuId ? undefined : 'none on this profile',
		},
		{
			key: 'tag',
			label: rowLabels.tag,
			available: Boolean(look.guild) && guild?.state === 'member',
			note: look.guild
				? guild?.state === 'member'
					? undefined
					: 'you are not in that server'
				: 'no server tag',
		},
		{
			key: 'frame',
			label: rowLabels.frame,
			available: Boolean(look.frameSkuId),
			note: look.frameSkuId ? undefined : 'none on this profile',
		},
	]

	const toggle = (key: keyof Choices, value: boolean) =>
		setChoices(previous => ({ ...previous, [key]: value }))

	return (
		<View style={styles.backdrop}>
			<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
			<View style={styles.sheet}>
				<View style={styles.handle} />
				<Text style={styles.title}>Copy appearance</Text>
				<Text style={styles.subtitle}>
					{`From @${look.username || look.displayName} · nothing changes until you press Apply`}
				</Text>

				<ScrollView
					style={styles.scroll}
					contentContainerStyle={styles.scrollBody}
					showsVerticalScrollIndicator={false}
				>
					<View style={styles.preview}>
						<View style={styles.bannerWrap}>
							{banner ? (
								<Image source={{ uri: banner }} style={styles.banner} />
							) : (
								<View
									style={[
										styles.banner,
										{ backgroundColor: accent ?? palette.row },
									]}
								/>
							)}
							<View style={styles.avatarRing}>
								{avatar ? (
									<Image source={{ uri: avatar }} style={styles.avatar} />
								) : (
									<View style={[styles.avatar, { backgroundColor: palette.off }]} />
								)}
							</View>
						</View>
						<View style={styles.previewHead}>
							<Text style={styles.previewTitle}>Preview</Text>
							{look.guild?.tag ? (
								<View style={styles.pill}>
									<Text style={styles.pillText}>{look.guild.tag}</Text>
								</View>
							) : null}
						</View>
						<Text style={styles.previewLine}>
							Banner, colour, decoration and frame on a mock card
						</Text>
						<Text style={styles.previewNote}>
							Your name, bio and badges stay yours.
						</Text>
					</View>

					{rows.map(row => (
						<View
							key={row.key}
							style={[styles.row, !row.available && styles.rowOff]}
						>
							<View style={styles.rowText}>
								<Text
									style={[
										styles.rowLabel,
										!row.available && styles.rowLabelOff,
									]}
								>
									{row.label}
								</Text>
								{row.note ? (
									<Text style={styles.rowNote}>{row.note}</Text>
								) : null}
							</View>
							<Switch
								value={Boolean(choices[row.key]) && row.available}
								onValueChange={value => toggle(row.key, value)}
								disabled={!row.available}
								trackColor={{ false: palette.off, true: palette.accent }}
								thumbColor={palette.onAccent}
							/>
						</View>
					))}

					{look.guild ? (
						<View style={styles.guild}>
							<Text style={styles.guildTitle}>
								{guild?.name ?? 'Server behind the tag'}
							</Text>
							<GuildBody guild={guild} />
						</View>
					) : null}

					<Pressable
						onPress={apply}
						disabled={busy}
						style={({ pressed }) => [
							styles.apply,
							pressed && styles.applyPressed,
							busy && styles.applyBusy,
						]}
						accessibilityRole="button"
						accessibilityLabel="Apply to my profile"
					>
						{busy ? (
							<ActivityIndicator color={palette.onAccent} />
						) : (
							<Text style={styles.applyText}>Apply to my profile</Text>
						)}
					</Pressable>

					{steps ? (
						<View style={styles.results}>
							{steps.map(step => (
								<View key={`${step.label}-${step.note ?? ''}`} style={styles.result}>
									<View
										style={[
											styles.dot,
											{ backgroundColor: step.ok ? palette.ok : palette.bad },
										]}
									/>
									<Text style={styles.resultText}>
										<Text style={styles.resultLabel}>{step.label}</Text>
										{step.ok
											? step.note
												? ` · ${step.note}`
												: ' · copied'
											: ` · ${step.note ?? 'not copied'}`}
									</Text>
								</View>
							))}
						</View>
					) : null}

					<Text style={styles.footnote}>
						Server tag only works if you are in that server. Frame and nameplate
						only if Discord lets the account use them.
					</Text>
				</ScrollView>
			</View>
		</View>
	)
}

function GuildBody({ guild }: { guild: GuildState | null }) {
	if (!guild) {
		return <Text style={styles.guildLine}>Checking the server</Text>
	}

	if (guild.state === 'member') {
		return (
			<>
				<Text style={styles.guildLine}>You are in this server.</Text>
				<Pressable
					onPress={() => openGuild(guild.guildId)}
					style={({ pressed }) => [styles.small, pressed && styles.smallPressed]}
					accessibilityRole="button"
					accessibilityLabel="Open server"
				>
					<Text style={styles.smallText}>Open server</Text>
				</Pressable>
			</>
		)
	}

	if (guild.state === 'invite') {
		return (
			<>
				<Text style={styles.guildLine}>
					You are not in this server. It has a public invite:
				</Text>
				<Pressable
					onPress={() => openUrl(guild.inviteUrl)}
					style={({ pressed }) => [styles.small, pressed && styles.smallPressed]}
					accessibilityRole="button"
					accessibilityLabel="Open invite"
				>
					<Text style={styles.smallText}>Open invite</Text>
				</Pressable>
			</>
		)
	}

	if (guild.state === 'public') {
		return (
			<Text style={styles.guildLine}>
				You are not in this server. It is public, but it gives no invite link,
				so search for its name to join.
			</Text>
		)
	}

	return (
		<Text style={styles.guildLine}>
			You are not in this server, and it is private. Discord gives no invite
			link for a server you are not in.
		</Text>
	)
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.65)',
		justifyContent: 'flex-end',
	},
	sheet: {
		backgroundColor: palette.card,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 18,
		paddingTop: 10,
		paddingBottom: 14,
		maxHeight: '94%',
	},
	handle: {
		alignSelf: 'center',
		width: 42,
		height: 4,
		borderRadius: 2,
		backgroundColor: palette.off,
		marginBottom: 14,
	},
	title: {
		color: palette.strong,
		fontSize: 24,
		fontWeight: '700',
	},
	subtitle: {
		color: palette.muted,
		fontSize: 13,
		marginTop: 4,
		marginBottom: 12,
	},
	scroll: { flexGrow: 0 },
	scrollBody: { paddingBottom: 26 },
	loading: { alignItems: 'center', paddingVertical: 40, gap: 10 },
	loadingText: { color: palette.muted, fontSize: 13 },
	preview: {
		backgroundColor: palette.row,
		borderRadius: 16,
		padding: 10,
		marginBottom: 10,
	},
	bannerWrap: { height: 92, justifyContent: 'flex-end' },
	banner: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		height: 74,
		borderRadius: 12,
	},
	avatarRing: {
		width: 56,
		height: 56,
		borderRadius: 28,
		backgroundColor: palette.row,
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 6,
	},
	avatar: { width: 50, height: 50, borderRadius: 25 },
	previewHead: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 6,
	},
	previewTitle: { color: palette.strong, fontSize: 15, fontWeight: '600' },
	pill: {
		backgroundColor: palette.off,
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 3,
	},
	pillText: { color: palette.text, fontSize: 11, fontWeight: '700' },
	previewLine: { color: palette.dim, fontSize: 12, marginTop: 4 },
	previewNote: { color: palette.muted, fontSize: 12, marginTop: 2 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: palette.row,
		borderRadius: 14,
		paddingHorizontal: 14,
		paddingVertical: 10,
		marginBottom: 8,
		minHeight: 52,
	},
	rowOff: { backgroundColor: palette.rowOff },
	rowText: { flex: 1, paddingRight: 12 },
	rowLabel: { color: palette.strong, fontSize: 15, fontWeight: '600' },
	rowLabelOff: { color: palette.muted },
	rowNote: { color: palette.muted, fontSize: 11, marginTop: 2 },
	guild: {
		backgroundColor: palette.row,
		borderRadius: 14,
		padding: 12,
		marginBottom: 10,
	},
	guildTitle: { color: palette.strong, fontSize: 14, fontWeight: '600' },
	guildLine: { color: palette.muted, fontSize: 12, marginTop: 4 },
	small: {
		alignSelf: 'flex-start',
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 999,
		paddingHorizontal: 12,
		paddingVertical: 5,
		marginTop: 8,
	},
	smallPressed: { opacity: 0.7 },
	smallText: { color: palette.accent, fontSize: 12, fontWeight: '600' },
	apply: {
		backgroundColor: palette.accent,
		borderRadius: 14,
		height: 50,
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 4,
	},
	applyPressed: { opacity: 0.85 },
	applyBusy: { opacity: 0.7 },
	applyText: { color: palette.onAccent, fontSize: 16, fontWeight: '700' },
	results: { marginTop: 10, gap: 4 },
	result: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
	dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
	resultText: { color: palette.muted, fontSize: 12, flex: 1 },
	resultLabel: { color: palette.text, fontWeight: '600' },
	footnote: { color: palette.muted, fontSize: 11, marginTop: 12, lineHeight: 16 },
})
