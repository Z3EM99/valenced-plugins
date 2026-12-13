/**
 * The sheet that does the copying.
 *
 * It opens from the Copy look button on a profile, or from the plugin page.
 * Everything on it is a preview until Apply is pressed: the sheet only reads,
 * and Apply is the single place that writes to the account.
 */

import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { useEffect, useRef, useState } from 'react'
import {
	ActivityIndicator,
	Image,
	Linking,
	Modal,
	PanResponder,
	Pressable,
	ScrollView,
	StyleSheet,
	Switch,
	Text,
	View,
} from 'react-native'
import {
	applyLook,
	type Choices,
	type Step,
	rowLabels,
	runLog,
} from './apply'
import {
	avatarUrl,
	bannerUrl,
	currentUserId,
	type GuildState,
	type Look,
	loadLook,
	readLook,
	resolveGuild,
} from './look'
import { clearUnowned } from './state'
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

/**
 * Discord's shop page for one collectible. The client has no single documented
 * entry point for a sku, so this asks for the shop openers by name and uses the
 * first one that exists; when none does, he is told where to look instead.
 */
function openCollectibleShop(skuId: string, name: string) {
	const openers = [
		'openCollectiblesShop',
		'navigateToCollectiblesShop',
		'showCollectiblesShop',
		'openCollectiblesShopHome',
	]

	for (const opener of openers) {
		try {
			const found = lookupModule(withProps(opener))[0] as
				| Record<string, (options: unknown) => unknown>
				| undefined
			const call = found?.[opener]
			if (typeof call === 'function') {
				call({ skuId, initialProductSkuId: skuId, skuIds: [skuId] })
				return
			}
		} catch {
			// Try the next name.
		}
	}

	try {
		ToastActionCreators.open('com.z3em99.copy-look.shop', {
			text: `The shop could not be opened from here. Look for ${name} in the shop.`,
		})
	} catch {
		// Nothing else to do.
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
	const [previewMine, setPreviewMine] = useState(false)
	const [confirming, setConfirming] = useState(false)

	// Dragging the header down closes the sheet, like any other sheet in the app.
	const pan = useRef(
		PanResponder.create({
			onStartShouldSetPanResponderCapture: () => true,
			onMoveShouldSetPanResponderCapture: (
				_event: unknown,
				gesture: { dy: number; dx: number },
			) => gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
			onPanResponderTerminationRequest: () => false,
			onPanResponderRelease: (
				_event: unknown,
				gesture: { dy: number; vy: number },
			) => {
				if (gesture.dy > 90 || gesture.vy > 0.7) onClose()
			},
		}),
	).current
	const [steps, setSteps] = useState<Step[] | null>(null)
	const [choices, setChoices] = useState<Choices>({
		avatar: true,
		banner: true,
		colour: true,
		decoration: true,
		effect: true,
		nameplate: true,
		tag: true,
		frame: true,
		bio: true,
		pronouns: true,
		status: true,
		nameStyles: true,
	})

	useEffect(() => {
		let alive = true
		void (async () => {
			const loaded = await loadLook(userId)
			if (!alive) return
			setLook(loaded)
			// Every part starts switched on: a part the source does not have
			// clears his own, so a second copy never leaves the first one behind.
			setChoices({
				avatar: true,
				banner: true,
				colour: true,
				decoration: true,
				effect: true,
				nameplate: true,
				tag: true,
				frame: true,
				bio: true,
				pronouns: true,
				status: true,
				nameStyles: true,
			})

			if (loaded.guild) {
				const resolved = await resolveGuild(loaded.guild.guildId)
				if (!alive) return
				setGuild(resolved)
			}
		})()
		return () => {
			alive = false
		}
	}, [userId])

	const apply = async () => {
		if (!look || busy) return
		setConfirming(false)
		setBusy(true)
		setSteps(null)
		try {
			const result = await applyLook(look, choices, {
				clearUnowned: clearUnowned(),
			})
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
					<View style={styles.header} {...pan.panHandlers}>
						<View style={styles.handle} />
					</View>
					<Pressable
						onPress={onClose}
						hitSlop={14}
						style={styles.close}
						accessibilityRole="button"
						accessibilityLabel="Close"
					>
						<Text style={styles.closeText}>✕</Text>
					</Pressable>
					<View style={styles.loading}>
						<ActivityIndicator color={palette.accent} />
						<Text style={styles.loadingText}>Reading the profile</Text>
					</View>
				</View>
			</View>
		)
	}

	// The card shows his account with the switched-on parts, once he asks for it.
	const own = readLook(currentUserId() ?? '')
	const mine = previewMine ? own : null
	const banner = mine
		? choices.banner
			? bannerUrl(look.userId, look.bannerHash, 600)
			: bannerUrl(mine.userId, mine.bannerHash, 600)
		: bannerUrl(look.userId, look.bannerHash, 600)
	const avatar = mine
		? choices.avatar
			? avatarUrl(look.userId, look.avatarHash, 160)
			: avatarUrl(mine.userId, mine.avatarHash, 160)
		: avatarUrl(look.userId, look.avatarHash, 160)
	const accent = hex(
		mine ? (choices.colour ? look.accentColor : mine.accentColor) : look.accentColor,
	)
	const tagText = mine
		? choices.tag
			? look.guild?.tag
			: mine.guild?.tag
		: look.guild?.tag
	const shownName = mine
		? mine.displayName || mine.username
		: look.displayName || look.username
	const shownHandle = mine ? mine.username : look.username

	const rows: {
		key: keyof Choices
		label: string
		available: boolean
		empty: boolean
		note?: string
		sku?: string | null
		owned?: boolean
	}[] = [
		{
			key: 'avatar',
			label: rowLabels.avatar,
			available: true,
			empty: !look.avatarHash,
			note: look.avatarHash ? undefined : 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'banner',
			label: rowLabels.banner,
			available: true,
			empty: !look.bannerHash,
			note: look.bannerHash ? undefined : 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'colour',
			label: rowLabels.colour,
			available: true,
			empty:
				typeof look.accentColor !== 'number' && !look.themeColors?.length,
			note:
				typeof look.accentColor === 'number' || look.themeColors?.length
					? undefined
					: 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'decoration',
			label: rowLabels.decoration,
			available: true,
			empty: !look.decorationSkuId,
			note: look.decorationSkuId ? undefined : 'nothing on this profile, so yours is cleared',
			sku: look.decorationSkuId,
			owned: own ? own.decorationSkuId === look.decorationSkuId : undefined,
		},
		{
			key: 'effect',
			label: rowLabels.effect,
			available: true,
			empty: !look.effectSkuId,
			note: look.effectSkuId ? undefined : 'nothing on this profile, so yours is cleared',
			sku: look.effectSkuId,
			owned: own ? own.effectSkuId === look.effectSkuId : undefined,
		},
		{
			key: 'nameplate',
			label: rowLabels.nameplate,
			available: true,
			empty: !look.nameplateSkuId,
			note: look.nameplateSkuId ? undefined : 'nothing on this profile, so yours is cleared',
			sku: look.nameplateSkuId,
			owned: own ? own.nameplateSkuId === look.nameplateSkuId : undefined,
		},
		{
			key: 'tag',
			label: rowLabels.tag,
			available: true,
			empty: !look.guild,
			note: !look.guild
				? 'no tag on this profile, so yours is cleared'
				: guild?.state === 'member'
					? undefined
					: 'you are not in that server, so Discord will refuse it',
		},
		{
			key: 'frame',
			label: rowLabels.frame,
			available: true,
			empty: !look.frameSkuId,
			note: look.frameSkuId ? undefined : 'nothing on this profile, so yours is cleared',
			sku: look.frameSkuId,
			owned: own ? own.frameSkuId === look.frameSkuId : undefined,
		},
		{
			key: 'bio',
			label: rowLabels.bio,
			available: true,
			empty: look.bio.length === 0,
			note: look.bio.length > 0 ? undefined : 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'pronouns',
			label: rowLabels.pronouns,
			available: true,
			empty: look.pronouns.length === 0,
			note:
				look.pronouns.length > 0
					? undefined
					: 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'status',
			label: rowLabels.status,
			available: true,
			empty: !look.status,
			note: look.status
				? look.status.text || 'a status with an emoji'
				: 'nothing on this profile, so yours is cleared',
		},
		{
			key: 'nameStyles',
			label: rowLabels.nameStyles,
			available: true,
			empty: !look.nameStyles,
			note: look.nameStyles
				? undefined
				: 'nothing on this profile, so yours is cleared',
		},
	]

	const chosen = rows
		.filter(row => row.available && choices[row.key])
		.map(row => row.label)

	// Parts this run would clear: nothing on the source, or not owned by him.
	const willClear = rows
		.filter(
			row =>
				choices[row.key] &&
				(row.empty ||
					(row.owned === false &&
						(row.key === 'decoration' ||
							row.key === 'effect' ||
							row.key === 'nameplate' ||
							row.key === 'frame'))),
		)
		.map(row => row.label)

	const toggle = (key: keyof Choices, value: boolean) =>
		setChoices(previous => ({ ...previous, [key]: value }))

	return (
		<View style={styles.backdrop}>
			<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
			<View style={styles.sheet}>
				<View style={styles.header} {...pan.panHandlers}>
					<View style={styles.handle} />
					<Text style={styles.title}>Copy appearance</Text>
					<Text style={styles.subtitle}>
						{`From @${look.username || look.displayName} · nothing changes until you press Apply`}
					</Text>
				</View>
				<Pressable
					onPress={onClose}
					hitSlop={14}
					style={({ pressed }) => [styles.close, pressed && styles.pressed]}
					accessibilityRole="button"
					accessibilityLabel="Close"
				>
					<Text style={styles.closeText}>✕</Text>
				</Pressable>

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
							<Text style={styles.previewTitle}>
								{mine ? 'Your profile' : 'Preview'}
							</Text>
							<View style={styles.previewActions}>
								{tagText ? (
									<View style={styles.pill}>
										<Text style={styles.pillText}>{tagText}</Text>
									</View>
								) : null}
								<Pressable
									onPress={() => setPreviewMine(value => !value)}
									style={({ pressed }) => [
										styles.previewButton,
										pressed && styles.pressed,
									]}
									accessibilityRole="button"
									accessibilityLabel={
										mine ? 'Back to his look' : 'Preview my profile'
									}
								>
									<Text style={styles.previewButtonText}>
										{mine ? 'Back' : 'Preview mine'}
									</Text>
								</Pressable>
							</View>
						</View>
						<Text style={styles.previewLine}>
							{mine
								? `${shownName} · @${shownHandle}`
								: 'Banner, colour, decoration and frame on a mock card'}
						</Text>
						<Text style={styles.previewNote}>
							{mine
								? 'Your account with the parts you switched on. Nothing is applied until you press Apply.'
								: 'Your name, bio and badges stay yours.'}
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
								{row.sku && row.owned === false ? (
									<Text style={styles.rowNote}>
										{`you do not own this ${row.label.toLowerCase()}`}
									</Text>
								) : row.note ? (
									<Text style={styles.rowNote}>{row.note}</Text>
								) : null}
							</View>
							{row.sku && row.owned === false ? (
								<Pressable
									onPress={() => openCollectibleShop(row.sku!, row.label)}
									style={({ pressed }) => [
										styles.shop,
										pressed && styles.pressed,
									]}
									accessibilityRole="button"
									accessibilityLabel={`Open the shop for ${row.label}`}
								>
									<Text style={styles.shopText}>Shop</Text>
								</Pressable>
							) : null}
							<Switch
								value={Boolean(choices[row.key])}
								onValueChange={value => toggle(row.key, value)}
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

					{confirming ? (
						<View style={styles.confirm}>
							<Text style={styles.confirmTitle}>
								Apply this look to your profile?
							</Text>
							<Text style={styles.confirmBody}>
								{chosen.length > 0
									? `This changes: ${chosen.join(', ')}.`
									: 'Nothing is switched on, so there is nothing to copy.'}
							</Text>
							{willClear.length > 0 ? (
								<Text style={styles.confirmWarn}>
									{`This clears your own ${willClear.join(', ')}: the other profile has nothing there, or you do not own it.`}
								</Text>
							) : null}
							<View style={styles.confirmActions}>
								<Pressable
									onPress={() => setConfirming(false)}
									style={({ pressed }) => [
										styles.cancelButton,
										pressed && styles.pressed,
									]}
									accessibilityRole="button"
									accessibilityLabel="Cancel"
								>
									<Text style={styles.cancelText}>Cancel</Text>
								</Pressable>
								<Pressable
									onPress={apply}
									style={({ pressed }) => [
										styles.apply,
										styles.applyInline,
										pressed && styles.applyPressed,
									]}
									accessibilityRole="button"
									accessibilityLabel="Yes, apply it"
								>
									<Text style={styles.applyText}>Yes, apply it</Text>
								</Pressable>
							</View>
						</View>
					) : (
						<Pressable
							onPress={() => setConfirming(true)}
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
					)}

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

					<View style={styles.logRow}>
						<Pressable
							onPress={() => {
								const body =
									runLog.length > 0
										? runLog.join('\n')
										: 'Copy Look: no run yet.'
								try {
									Clipboard.setString(body)
									ToastActionCreators.open('com.z3em99.copy-look.log', {
										text: runLog.length > 0 ? 'Log copied' : 'Nothing run yet',
									})
								} catch {
									// Nothing to copy from.
								}
							}}
							style={({ pressed }) => [
								styles.logButton,
								pressed && styles.pressed,
							]}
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
	header: { paddingBottom: 2 },
	close: {
		position: 'absolute',
		top: 8,
		right: 12,
		width: 32,
		height: 32,
		alignItems: 'center',
		justifyContent: 'center',
	},
	closeText: { color: palette.muted, fontSize: 16, fontWeight: '600' },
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
	scrollBody: { paddingBottom: 44 },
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
	previewActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	previewButton: {
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 999,
		paddingHorizontal: 10,
		paddingVertical: 4,
	},
	previewButtonText: { color: palette.accent, fontSize: 11, fontWeight: '600' },
	pressed: { opacity: 0.7 },
	shop: {
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 999,
		paddingHorizontal: 10,
		paddingVertical: 4,
		marginRight: 10,
	},
	shopText: { color: palette.accent, fontSize: 11, fontWeight: '600' },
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
	applyInline: { flex: 1, marginTop: 0 },
	confirm: {
		backgroundColor: palette.row,
		borderRadius: 14,
		padding: 14,
		marginTop: 4,
	},
	confirmTitle: { color: palette.strong, fontSize: 15, fontWeight: '700' },
	confirmBody: { color: palette.muted, fontSize: 12, marginTop: 6, lineHeight: 17 },
	confirmWarn: { color: palette.bad, fontSize: 11, marginTop: 6, lineHeight: 16 },
	confirmActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 12,
	},
	cancelButton: {
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 14,
		height: 50,
		paddingHorizontal: 18,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cancelText: { color: palette.text, fontSize: 15, fontWeight: '600' },
	results: { marginTop: 10, gap: 4 },
	result: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
	dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
	resultText: { color: palette.muted, fontSize: 12, flex: 1 },
	resultLabel: { color: palette.text, fontWeight: '600' },
	logRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 12,
		marginBottom: 8,
	},
	logHint: { color: palette.muted, fontSize: 11 },
	logButton: {
		alignSelf: 'flex-start',
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 6,
		marginTop: 12,
	},
	logText: { color: palette.text, fontSize: 12, fontWeight: '600' },
	footnote: { color: palette.muted, fontSize: 11, marginTop: 12, lineHeight: 16 },
})
