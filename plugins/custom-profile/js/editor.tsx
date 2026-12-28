/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor: the profile as it will look at the top, then one card per group
 * of settings, each row a label and its value. Nothing is written until Save is
 * pressed, and the preview follows the draft, so what is on screen is what will
 * be saved.
 *
 * The badge and shop screens are part of the same screen rather than separate
 * windows: they replace the list while open and come back to it.
 */
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useMemo, useState, type ReactNode } from 'react'
import {
	Image,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import { log, noteError } from './log'
import { loadShop, type ShopItem } from './shop'
import {
	gradientPair,
	mix,
	parseHex,
	toHex,
	type BadgeArt,
	type BadgeChoice,
	type Badges,
	type Cosmetics,
	type Preset,
	type Profile,
} from './store'

const BG = '#000000'
const CARD = '#1a1b1e'
const ROW = '#232428'
const LINE = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const DIM = '#5c5f66'
const BLUE = '#5865f2'

const QUICK = [
	'#5865F2', '#EB459E', '#57F287', '#FEE75C', '#ED4245', '#F0B429',
	'#8B5CF6', '#00B0F4', '#FFFFFF', '#1A1B1E', '#3BA55D', '#F47FFF',
]

/** How many slices the banner is drawn in; enough that no band shows. */
const BANDS = 40

type Screen = 'list' | 'badges' | 'presets' | 'shop-decoration' | 'shop-effect' | 'shop-frame' | 'shop-nameplate' | 'shop-namestyle'

interface Props {
	profile: Profile
	presets: Preset[]
	badgeArt: Record<string, BadgeArt>
	onSave: (profile: Profile) => void
	onSavePreset: (name: string, profile: Profile) => void
	onDeletePreset: (index: number) => void
	onClose: () => void
}

/* ---------------------------------------------------------------- pieces -- */

function Card({ title, children }: { title?: string; children: ReactNode }) {
	return (
		<View style={s.card}>
			{title ? <Text style={s.cardTitle}>{title}</Text> : null}
			{children}
		</View>
	)
}

function Divider() {
	return <View style={s.divider} />
}

/** A row that opens something. */
function Row(props: {
	label: string
	value?: string
	onPress?: () => void
	last?: boolean
}) {
	return (
		<>
			<Pressable style={s.row} onPress={props.onPress} disabled={!props.onPress}>
				<Text style={s.rowLabel}>{props.label}</Text>
				<Text style={s.rowValue} numberOfLines={1}>
					{props.value || 'Not set'}
				</Text>
			</Pressable>
			{props.last ? null : <Divider />}
		</>
	)
}

/** A row you type into: label on the left, the field on the right. */
function FieldRow(props: {
	label: string
	value: string
	placeholder?: string
	onChange: (value: string) => void
	onPaste?: () => void
	last?: boolean
}) {
	return (
		<>
			<View style={s.row}>
				<Text style={s.rowLabel}>{props.label}</Text>
				<TextInput
					style={s.rowInput}
					value={props.value}
					placeholder={props.placeholder}
					placeholderTextColor={DIM}
					onChangeText={props.onChange}
					autoCapitalize="none"
					autoCorrect={false}
				/>
				{props.onPaste ? (
					<Pressable style={s.paste} onPress={props.onPaste}>
						<Text style={s.pasteText}>Paste</Text>
					</Pressable>
				) : null}
			</View>
			{props.last ? null : <Divider />}
		</>
	)
}

/** The banner: the picture when there is one, otherwise the colours. */
function Banner({ profile }: { profile: Profile }) {
	const pair = gradientPair(profile)
	if (profile.banner) {
		return (
			<Image
				source={{ uri: profile.banner }}
				style={s.bannerImage}
				resizeMode="cover"
			/>
		)
	}
	if (!pair) return <View style={[s.bannerImage, { backgroundColor: BLUE }]} />
	return (
		<View style={s.bannerImage}>
			{Array.from({ length: BANDS }, (_, index) => (
				<View
					key={index}
					style={{ flex: 1, backgroundColor: mix(pair[0], pair[1], index / (BANDS - 1)) }}
				/>
			))}
		</View>
	)
}

function Preview({
	profile,
	badges,
}: {
	profile: Profile
	badges: BadgeChoice[]
}) {
	const initial = useMemo(() => {
		const source = profile.globalName || profile.username || 'You'
		return source.trim().slice(0, 1).toUpperCase() || 'Y'
	}, [profile.globalName, profile.username])

	return (
		<View style={s.preview}>
			<View style={s.banner}>
				<Banner profile={profile} />
			</View>
			<View style={s.previewBody}>
				<View style={s.previewTop}>
					{profile.avatar ? (
						<Image source={{ uri: profile.avatar }} style={s.avatar} resizeMode="cover" />
					) : (
						<View style={[s.avatar, s.avatarFallback]}>
							<Text style={s.avatarLetter}>{initial}</Text>
						</View>
					)}
					<View style={s.previewNames}>
						<Text style={s.name} numberOfLines={1}>
							{profile.globalName || profile.username || 'Your name'}
						</Text>
						<Text style={s.handle} numberOfLines={1}>
							{profile.username ? `@${profile.username}` : '@username'}
						</Text>
					</View>
				</View>
				{badges.length > 0 ? (
					<View style={s.badgeRow}>
						{badges.map(badge => (
							<Image
								key={badge.id}
								source={{ uri: badge.url }}
								style={s.badgeImage}
								resizeMode="contain"
							/>
						))}
					</View>
				) : null}
				{profile.pronouns ? (
					<View style={s.pill}>
						<Text style={s.pillText}>{profile.pronouns}</Text>
					</View>
				) : null}
				{profile.bio ? (
					<Text style={s.bio} numberOfLines={3}>
						{profile.bio}
					</Text>
				) : null}
			</View>
		</View>
	)
}

/* ------------------------------------------------------------------ main -- */

export default function Editor({
	profile,
	presets,
	badgeArt,
	onSave,
	onSavePreset,
	onDeletePreset,
	onClose,
}: Props) {
	const [draft, setDraft] = useState<Profile>(() =>
		profile.color1 === undefined && profile.color2 === undefined
			? { ...profile, color1: 0x5865f2, color2: 0xeb459e }
			: profile,
	)
	const [screen, setScreen] = useState<Screen>('list')
	const [palette, setPalette] = useState<'color1' | 'color2' | null>(null)
	const [presetName, setPresetName] = useState('')
	const [naming, setNaming] = useState(false)
	const [shopItems, setShopItems] = useState<ShopItem[] | null>(null)
	const [shopError, setShopError] = useState<string | null>(null)
	const [badgeId, setBadgeId] = useState('')
	const [badgeUrl, setBadgeUrl] = useState('')

	const set = (patch: Partial<Profile>) => setDraft(current => ({ ...current, ...patch }))
	const setBadges = (patch: Partial<Badges>) =>
		setDraft(current => ({ ...current, badges: { ...(current.badges ?? {}), ...patch } }))
	const setShop = (patch: Partial<Cosmetics>) =>
		setDraft(current => ({ ...current, cosmetics: { ...(current.cosmetics ?? {}), ...patch } }))

	const badges = draft.badges ?? {}
	const shop = draft.cosmetics ?? {}
	const chosen = badges.chosen ?? []

	const paste = (key: 'avatar' | 'banner') => {
		try {
			const text = Clipboard.getString()
			if (typeof text === 'string' && text.trim()) {
				set({ [key]: text.trim() } as Partial<Profile>)
				log(`pasted ${key}`)
			}
		} catch (error) {
			noteError('paste', error)
		}
	}

	const toggleBadge = (id: string) => {
		const art = badgeArt[id]
		if (!art) return
		const exists = chosen.some(badge => badge.id === id)
		setBadges({
			chosen: exists
				? chosen.filter(badge => badge.id !== id)
				: [...chosen, { id, description: art.description, url: art.url, icon: art.icon }],
		})
	}

	const openShop = (target: Screen) => {
		setScreen(target)
		if (shopItems === null && shopError === null) {
			loadShop()
				.then(result => {
					setShopItems(result.items)
					setShopError(result.error ?? null)
				})
				.catch(error => {
					noteError('shop', error)
					setShopError('the shop could not be read')
				})
		}
	}

	const shopKey = (value: Screen): keyof Cosmetics | null => {
		switch (value) {
			case 'shop-decoration':
				return 'decoration'
			case 'shop-effect':
				return 'effect'
			case 'shop-frame':
				return 'frame'
			case 'shop-nameplate':
				return 'nameplateSku'
			default:
				return null
		}
	}

	/* ------------------------------------------------------- sub screens -- */

	if (screen === 'badges') {
		const library = Object.entries(badgeArt)
		return (
			<View style={s.root}>
				<Header title="Badges" onBack={() => setScreen('list')} />
				<ScrollView contentContainerStyle={s.body}>
					<Text style={s.lead}>
						Badges are drawn from the pictures Discord gives them. This list fills up as profiles
						are opened.
					</Text>
					{library.length === 0 ? (
						<Text style={s.empty}>
							No badge pictures yet. Open a few profiles, then come back.
						</Text>
					) : (
						<View style={s.grid}>
							{library.map(([id, art]) => {
								const on = chosen.some(badge => badge.id === id)
								return (
									<Pressable
										key={id}
										style={[s.tile, on ? s.tileOn : null]}
										onPress={() => toggleBadge(id)}
									>
										<Image source={{ uri: art.url }} style={s.tileImage} resizeMode="contain" />
										<Text style={s.tileText} numberOfLines={2}>
											{art.description ?? id}
										</Text>
									</Pressable>
								)
							})}
						</View>
					)}

					<Card title="Add one by hand">
						<FieldRow
							label="Badge id"
							value={badgeId}
							placeholder="premium"
							onChange={setBadgeId}
						/>
						<FieldRow
							label="Picture link"
							value={badgeUrl}
							placeholder="https://cdn.discordapp.com/..."
							onChange={setBadgeUrl}
							last
						/>
					</Card>
					<Pressable
						style={[s.primary, { marginTop: 12 }]}
						onPress={() => {
							const id = badgeId.trim()
							const url = badgeUrl.trim()
							if (!id || !url.startsWith('https://')) return
							setBadges({ chosen: [...chosen, { id, description: id, url }] })
							setBadgeId('')
							setBadgeUrl('')
						}}
					>
						<Text style={s.primaryText}>Add badge</Text>
					</Pressable>
				</ScrollView>
			</View>
		)
	}

	if (screen.startsWith('shop-')) {
		const key = shopKey(screen)
		const current = key ? (shop[key] as string | undefined) : undefined
		return (
			<View style={s.root}>
				<Header title="Discord shop" onBack={() => setScreen('list')} />
				<ScrollView contentContainerStyle={s.body}>
					{shopItems === null && !shopError ? (
						<Text style={s.lead}>Reading the shop...</Text>
					) : null}
					{shopError ? <Text style={s.empty}>{shopError}</Text> : null}
					{shopItems && shopItems.length > 0 ? (
						<View style={s.grid}>
							{shopItems.map(item => (
								<Pressable
									key={`${item.skuId}-${item.name}`}
									style={[s.tile, current === item.skuId ? s.tileOn : null]}
									onPress={() => {
										if (!key) return
										if (key === 'nameplateSku') {
											setShop({
												nameplateSku: item.skuId,
												nameplateAsset: item.asset,
											})
										} else {
											setShop({ [key]: item.skuId } as Partial<Cosmetics>)
										}
										setScreen('list')
									}}
								>
									{item.imageUrl ? (
										<Image source={{ uri: item.imageUrl }} style={s.tileImage} resizeMode="contain" />
									) : (
										<View style={s.tileImage} />
									)}
									<Text style={s.tileText} numberOfLines={2}>
										{item.name}
									</Text>
								</Pressable>
							))}
						</View>
					) : null}
					<Card title="Or type the id">
						<FieldRow
							label="Sku id"
							value={(key ? (shop[key] as string | undefined) : undefined) ?? ''}
							placeholder="sku id"
							onChange={value => {
								if (!key) return
								setShop({ [key]: value.trim() || undefined } as Partial<Cosmetics>)
							}}
							last
						/>
					</Card>
				</ScrollView>
			</View>
		)
	}

	if (screen === 'presets') {
		return (
			<View style={s.root}>
				<Header title="Presets" onBack={() => setScreen('list')} />
				<ScrollView contentContainerStyle={s.body}>
					{presets.length === 0 ? (
						<Text style={s.empty}>Nothing saved yet.</Text>
					) : (
						<Card>
							{presets.map((preset, index) => (
								<View key={`${preset.name}-${index}`}>
									<View style={s.row}>
										<Pressable
											style={s.presetMain}
											onPress={() => {
												setDraft({ ...preset.profile })
												setScreen('list')
												log(`loaded preset ${preset.name}`)
											}}
										>
											<Text style={s.rowLabel}>{preset.name}</Text>
										</Pressable>
										<Pressable style={s.small} onPress={() => onDeletePreset(index)}>
											<Text style={s.smallText}>Delete</Text>
										</Pressable>
									</View>
									{index === presets.length - 1 ? null : <Divider />}
								</View>
							))}
						</Card>
					)}
					{naming ? (
						<View style={s.namingRow}>
							<TextInput
								style={s.nameInput}
								value={presetName}
								placeholder="Preset name..."
								placeholderTextColor={DIM}
								onChangeText={setPresetName}
								autoFocus
							/>
							<Pressable
								style={s.small}
								onPress={() => {
									onSavePreset(presetName, draft)
									setPresetName('')
									setNaming(false)
								}}
							>
								<Text style={s.smallText}>Save</Text>
							</Pressable>
						</View>
					) : (
						<Pressable style={[s.primary, { marginTop: 12 }]} onPress={() => setNaming(true)}>
							<Text style={s.primaryText}>Save current as a preset</Text>
						</Pressable>
					)}
				</ScrollView>
			</View>
		)
	}

	/* --------------------------------------------------------- the list -- */

	return (
		<View style={s.root}>
			<View style={s.header}>
				<Text style={s.title}>Custom Profile</Text>
				<Pressable style={s.close} onPress={onClose}>
					<Text style={s.closeText}>X</Text>
				</Pressable>
			</View>

			<ScrollView style={s.scroll} contentContainerStyle={s.body}>
				<Preview profile={draft} badges={chosen} />

				<Card title="Profile">
					<FieldRow
						label="Username"
						value={draft.username ?? ''}
						placeholder="my_username_00"
						onChange={value => {
							const lower = value.toLowerCase()
							set({ username: lower.trim() ? lower : undefined })
						}}
					/>
					<FieldRow
						label="Display name"
						value={draft.globalName ?? ''}
						placeholder="My Name"
						onChange={value => set({ globalName: value.trim() ? value : undefined })}
					/>
					<FieldRow
						label="Picture"
						value={draft.avatar ?? ''}
						placeholder="Image link"
						onChange={value => set({ avatar: value.trim() || undefined })}
						onPaste={() => paste('avatar')}
					/>
					<FieldRow
						label="Banner"
						value={draft.banner ?? ''}
						placeholder="Image link"
						onChange={value => set({ banner: value.trim() || undefined })}
						onPaste={() => paste('banner')}
					/>
					<FieldRow
						label="Bio"
						value={draft.bio ?? ''}
						placeholder="My description"
						onChange={value => set({ bio: value.slice(0, 190) })}
					/>
					<FieldRow
						label="Pronouns"
						value={draft.pronouns ?? ''}
						placeholder="he/him"
						onChange={value => set({ pronouns: value.trim() ? value : undefined })}
					/>
					<FieldRow
						label="Created"
						value={draft.createdAt ?? ''}
						placeholder="2019-05-06"
						onChange={value => set({ createdAt: value.trim() || undefined })}
						last
					/>
				</Card>

				<Card title="Colours">
					{(['color1', 'color2'] as const).map((key, index) => (
						<View key={key}>
							<View style={s.row}>
								<Pressable
									style={[s.swatch, { backgroundColor: toHex(draft[key]) || BLUE }]}
									onPress={() => setPalette(current => (current === key ? null : key))}
								/>
								<TextInput
									style={[s.rowInput, s.mono]}
									value={toHex(draft[key])}
									placeholder="#5865F2"
									placeholderTextColor={DIM}
									autoCapitalize="characters"
									autoCorrect={false}
									maxLength={7}
									onChangeText={value => {
										const clean = value.trim()
										if (!clean) {
											set({ [key]: undefined } as Partial<Profile>)
											return
										}
										const parsed = parseHex(clean)
										if (parsed !== undefined) set({ [key]: parsed } as Partial<Profile>)
									}}
								/>
								<Pressable
									style={s.small}
									onPress={() => setPalette(current => (current === key ? null : key))}
								>
									<Text style={s.smallText}>Pick</Text>
								</Pressable>
							</View>
							{palette === key ? (
								<View style={s.palette}>
									{QUICK.map(hex => (
										<Pressable
											key={hex}
											style={[s.chip, { backgroundColor: hex }]}
											onPress={() => {
												const parsed = parseHex(hex)
												if (parsed !== undefined) set({ [key]: parsed } as Partial<Profile>)
												setPalette(null)
											}}
										/>
									))}
								</View>
							) : null}
							{index === 0 ? <Divider /> : null}
						</View>
					))}
				</Card>

				<Card title="Badges">
					<Row
						label="Badges"
						value={chosen.length ? `${chosen.length} chosen` : 'None chosen'}
						onPress={() => setScreen('badges')}
					/>
					<FieldRow
						label="Nitro level"
						value={badges.nitroLevel === undefined ? '' : String(badges.nitroLevel)}
						placeholder="0"
						onChange={value => {
							const clean = value.replace(/[^0-9]/g, '')
							setBadges({ nitroLevel: clean ? Number.parseInt(clean, 10) : undefined })
						}}
					/>
					<FieldRow
						label="Old name"
						value={badges.oldName ?? ''}
						placeholder="OldUser#0000"
						onChange={value => setBadges({ oldName: value.trim() ? value : undefined })}
					/>
					<FieldRow
						label="Boost months"
						value={badges.boostMonths === undefined ? '' : String(badges.boostMonths)}
						placeholder="0"
						onChange={value => {
							const clean = value.replace(/[^0-9]/g, '')
							setBadges({ boostMonths: clean ? Number.parseInt(clean, 10) : undefined })
						}}
						last
					/>
				</Card>

				<Card title="Shop">
					<Row
						label="Avatar decoration"
						value={shop.decoration}
						onPress={() => openShop('shop-decoration')}
					/>
					<Row label="Profile effect" value={shop.effect} onPress={() => openShop('shop-effect')} />
					<Row label="Profile frame" value={shop.frame} onPress={() => openShop('shop-frame')} />
					<Row
						label="Nameplate"
						value={shop.nameplateSku}
						onPress={() => openShop('shop-nameplate')}
					/>
					<Row
						label="Name style"
						value={
							shop.nameFont === undefined && shop.nameEffect === undefined
								? undefined
								: `${shop.nameFont ?? 0} / ${shop.nameEffect ?? 0}`
						}
						onPress={() => openShop('shop-namestyle')}
						last
					/>
				</Card>

				<Card title="Presets">
					<Row
						label="Saved presets"
						value={presets.length ? `${presets.length}` : 'None'}
						onPress={() => setScreen('presets')}
						last
					/>
				</Card>

				<Text style={s.footnote}>Only you see this profile. Nothing leaves this phone.</Text>
			</ScrollView>

			<View style={s.footer}>
				<Pressable
					style={s.reset}
					onPress={() => {
						setDraft({ color1: 0x5865f2, color2: 0xeb459e })
						setPalette(null)
					}}
				>
					<Text style={s.resetText}>Reset</Text>
				</Pressable>
				<Pressable style={s.save} onPress={() => onSave(draft)}>
					<Text style={s.saveText}>Save</Text>
				</Pressable>
			</View>
		</View>
	)
}

function Header({ title, onBack }: { title: string; onBack: () => void }) {
	return (
		<View style={s.header}>
			<Pressable style={s.close} onPress={onBack}>
				<Text style={s.closeText}>{'<'}</Text>
			</Pressable>
			<Text style={s.title}>{title}</Text>
			<View style={s.close} />
		</View>
	)
}

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: BG, overflow: 'hidden' },
	header: {
		height: 52,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: LINE,
	},
	title: { color: TEXT, fontSize: 17, fontWeight: '700' },
	close: {
		width: 34,
		height: 34,
		borderRadius: 17,
		backgroundColor: CARD,
		alignItems: 'center',
		justifyContent: 'center',
	},
	closeText: { color: '#b7bac0', fontSize: 15, fontWeight: '600' },
	scroll: { flex: 1 },
	body: { padding: 12, paddingBottom: 28 },
	lead: { color: MUTED, fontSize: 12, lineHeight: 17, marginBottom: 10 },
	empty: { color: DIM, fontSize: 12, lineHeight: 17, marginBottom: 10 },
	preview: {
		backgroundColor: CARD,
		borderRadius: 14,
		overflow: 'hidden',
		marginBottom: 12,
	},
	banner: { height: 104, backgroundColor: BLUE, overflow: 'hidden' },
	bannerImage: { width: '100%', height: 104 },
	previewBody: { paddingHorizontal: 12, paddingBottom: 12 },
	previewTop: { flexDirection: 'row', alignItems: 'flex-end', marginTop: -30 },
	avatar: {
		width: 64,
		height: 64,
		borderRadius: 32,
		borderWidth: 3,
		borderColor: CARD,
		backgroundColor: ROW,
	},
	avatarFallback: { alignItems: 'center', justifyContent: 'center' },
	avatarLetter: { color: '#f0b429', fontSize: 24, fontWeight: '700' },
	previewNames: { flex: 1, marginLeft: 10, paddingBottom: 4 },
	name: { color: TEXT, fontSize: 17, fontWeight: '700' },
	handle: { color: MUTED, fontSize: 12, marginTop: 1 },
	badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
	badgeImage: { width: 18, height: 18 },
	pill: {
		alignSelf: 'flex-start',
		backgroundColor: ROW,
		borderRadius: 5,
		paddingHorizontal: 7,
		paddingVertical: 2,
		marginTop: 8,
	},
	pillText: { color: '#c9ccd1', fontSize: 11 },
	bio: { color: '#c9ccd1', fontSize: 12, marginTop: 8, lineHeight: 16 },
	card: {
		backgroundColor: CARD,
		borderRadius: 12,
		marginBottom: 12,
		overflow: 'hidden',
		paddingTop: 4,
	},
	cardTitle: {
		color: MUTED,
		fontSize: 11,
		letterSpacing: 0.8,
		textTransform: 'uppercase',
		marginTop: 10,
		marginBottom: 4,
		marginHorizontal: 12,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: 44,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	rowLabel: { color: TEXT, fontSize: 13, width: 116 },
	rowInput: {
		flex: 1,
		color: TEXT,
		fontSize: 13,
		paddingVertical: 0,
		textAlign: 'right',
	},
	rowValue: { flex: 1, color: MUTED, fontSize: 13, textAlign: 'right' },
	mono: { fontFamily: 'monospace' },
	divider: { height: StyleSheet.hairlineWidth, backgroundColor: LINE, marginLeft: 12 },
	paste: {
		marginLeft: 8,
		paddingHorizontal: 10,
		paddingVertical: 5,
		backgroundColor: ROW,
		borderRadius: 7,
	},
	pasteText: { color: '#dcddde', fontSize: 12 },
	small: {
		paddingHorizontal: 10,
		paddingVertical: 5,
		backgroundColor: ROW,
		borderRadius: 7,
	},
	smallText: { color: '#dcddde', fontSize: 12 },
	swatch: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: LINE,
		marginRight: 10,
	},
	palette: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
		paddingHorizontal: 12,
		paddingBottom: 12,
	},
	chip: { width: 28, height: 28, borderRadius: 14 },
	grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	tile: {
		width: '31%',
		backgroundColor: CARD,
		borderRadius: 10,
		borderWidth: 1,
		borderColor: 'transparent',
		padding: 8,
		alignItems: 'center',
	},
	tileOn: { borderColor: BLUE },
	tileImage: { width: 44, height: 44, borderRadius: 6 },
	tileText: { color: MUTED, fontSize: 10, marginTop: 6, textAlign: 'center' },
	presetMain: { flex: 1 },
	namingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
	nameInput: {
		flex: 1,
		height: 40,
		backgroundColor: CARD,
		borderRadius: 9,
		paddingHorizontal: 12,
		color: TEXT,
		fontSize: 13,
	},
	primary: {
		height: 44,
		borderRadius: 10,
		backgroundColor: BLUE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	primaryText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
	footnote: { color: DIM, fontSize: 11, marginTop: 2, marginBottom: 8, textAlign: 'center' },
	footer: {
		flexDirection: 'row',
		gap: 10,
		padding: 12,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: LINE,
		backgroundColor: '#0a0a0c',
	},
	reset: {
		flex: 1,
		height: 44,
		borderRadius: 10,
		backgroundColor: '#1f2024',
		alignItems: 'center',
		justifyContent: 'center',
	},
	resetText: { color: TEXT, fontSize: 14, fontWeight: '600' },
	save: {
		flex: 2,
		height: 44,
		borderRadius: 10,
		backgroundColor: BLUE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	saveText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
})
