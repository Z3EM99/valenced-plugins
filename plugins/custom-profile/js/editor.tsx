/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor: a plain vertical list of labelled fields, sections marked with a
 * small-caps heading and a hairline above them, badge and nitro chips two to a
 * row, and a fixed bar at the bottom. Nothing is written until Save is pressed.
 *
 * The badge, shop and preset screens replace the list while they are open and
 * come back to it, so the list itself stays short.
 */
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useState, type ReactNode } from 'react'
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
const FIELD = '#1a1b1e'
const OUTLINE = '#2c2e33'
const LABEL = '#9a9a9e'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const DIM = '#5c5f66'
const BLUE = '#5865f2'
const RED = '#ed4245'

/** The nitro badge levels, as the chips name them. */
const NITRO: Array<{ label: string; months: number; tint: string }> = [
	{ label: 'None', months: -1, tint: '#4a4c52' },
	{ label: 'Nitro (0 months)', months: 0, tint: '#8b5cf6' },
	{ label: 'Bronze (1 month)', months: 1, tint: '#b06a3b' },
	{ label: 'Silver (3 months)', months: 3, tint: '#b9bbbe' },
	{ label: 'Gold (6 months)', months: 6, tint: '#f0b429' },
	{ label: 'Platinum (12 months)', months: 12, tint: '#5ec8c8' },
	{ label: 'Diamond (24 months)', months: 24, tint: '#7fd0ff' },
]

type Screen =
	| 'list'
	| 'badges'
	| 'presets'
	| 'shop-decoration'
	| 'shop-effect'
	| 'shop-frame'
	| 'shop-nameplate'

interface Props {
	profile: Profile
	presets: Preset[]
	badgeArt: Record<string, BadgeArt>
	onSave: (profile: Profile) => void
	onRepair: () => void
	onSavePreset: (name: string, profile: Profile) => void
	onDeletePreset: (index: number) => void
	onClose: () => void
}

/* ---------------------------------------------------------------- pieces -- */

function Label({ children }: { children: ReactNode }) {
	return <Text style={s.label}>{children}</Text>
}

/** A small calendar drawn from two views, so no icon asset is needed. */
function CalendarMark() {
	return (
		<View style={s.calendar}>
			<View style={s.calendarBar} />
		</View>
	)
}

function ClearButton({ onPress }: { onPress: () => void }) {
	return (
		<Pressable style={s.clear} onPress={onPress}>
			<Text style={s.clearText}>x</Text>
		</Pressable>
	)
}

/** A labelled text field, with an optional mark, an optional action and a clear. */
function Field(props: {
	label: string
	value: string
	placeholder?: string
	multiline?: boolean
	mono?: boolean
	mark?: ReactNode
	action?: { text: string; onPress: () => void }
	onChange: (value: string) => void
	onClear?: () => void
}) {
	return (
		<View>
			<Label>{props.label}</Label>
			<View style={[s.inputRow, props.multiline ? s.inputTall : null]}>
				{props.mark ? <View style={s.mark}>{props.mark}</View> : null}
				<TextInput
					style={[
						s.input,
						props.mono ? s.mono : null,
						props.multiline ? s.inputMultiline : null,
					]}
					value={props.value}
					placeholder={props.placeholder}
					placeholderTextColor={DIM}
					multiline={props.multiline}
					onChangeText={props.onChange}
					autoCapitalize="none"
					autoCorrect={false}
				/>
				{props.action ? (
					<Pressable style={s.inlineAction} onPress={props.action.onPress}>
						<Text style={s.inlineActionText}>{props.action.text}</Text>
					</Pressable>
				) : null}
				{props.onClear ? <ClearButton onPress={props.onClear} /> : null}
			</View>
		</View>
	)
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<View style={s.section}>
			<View style={s.sectionRule} />
			<Text style={s.sectionTitle}>{title}</Text>
			{children}
		</View>
	)
}

/** One outlined pill, the shape every choice on this screen uses. */
function Chip(props: {
	label: string
	on?: boolean
	icon?: ReactNode
	onPress: () => void
}) {
	return (
		<Pressable style={[s.chip, props.on ? s.chipOn : null]} onPress={props.onPress}>
			{props.icon ? <View style={s.chipIcon}>{props.icon}</View> : null}
			<Text style={[s.chipText, props.on ? s.chipTextOn : null]}>{props.label}</Text>
		</Pressable>
	)
}

/* ------------------------------------------------------------------ main -- */

export default function Editor({
	profile,
	presets,
	badgeArt,
	onSave,
	onRepair,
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
						Badges are drawn from the pictures Discord gives them. This list fills up as
						profiles are opened.
					</Text>
					<View style={s.chips}>
						{library.map(([id, art]) => (
							<Chip
								key={id}
								label={art.description ?? id}
								on={chosen.some(badge => badge.id === id)}
								icon={<Image source={{ uri: art.url }} style={s.chipArt} resizeMode="contain" />}
								onPress={() => toggleBadge(id)}
							/>
						))}
					</View>
					{library.length === 0 ? (
						<Text style={s.empty}>No badge pictures yet. Open a few profiles, then come back.</Text>
					) : null}

					<Section title="Add one by hand">
						<Field label="Badge id" value={badgeId} placeholder="premium" onChange={setBadgeId} />
						<Field
							label="Picture link"
							value={badgeUrl}
							placeholder="https://cdn.discordapp.com/..."
							onChange={setBadgeUrl}
						/>
						<Pressable
							style={s.outlined}
							onPress={() => {
								const id = badgeId.trim()
								const url = badgeUrl.trim()
								if (!id || !url.startsWith('https://')) return
								setBadges({ chosen: [...chosen, { id, description: id, url }] })
								setBadgeId('')
								setBadgeUrl('')
							}}
						>
							<Text style={s.outlinedText}>Add badge</Text>
						</Pressable>
					</Section>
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
					{shopItems === null && !shopError ? <Text style={s.lead}>Reading the shop...</Text> : null}
					{shopError ? <Text style={s.empty}>{shopError}</Text> : null}
					<View style={s.chips}>
						{(shopItems ?? []).map(item => (
							<Chip
								key={`${item.skuId}-${item.name}`}
								label={item.name}
								on={current === item.skuId}
								icon={
									item.imageUrl ? (
										<Image source={{ uri: item.imageUrl }} style={s.chipArt} resizeMode="contain" />
									) : undefined
								}
								onPress={() => {
									if (!key) return
									if (key === 'nameplateSku') {
										setShop({ nameplateSku: item.skuId, nameplateAsset: item.asset })
									} else {
										setShop({ [key]: item.skuId } as Partial<Cosmetics>)
									}
									setScreen('list')
								}}
							/>
						))}
					</View>
					<Section title="Or type the id">
						<Field
							label="Sku id"
							value={current ?? ''}
							placeholder="sku id"
							onChange={value => {
								if (!key) return
								setShop({ [key]: value.trim() || undefined } as Partial<Cosmetics>)
							}}
						/>
					</Section>
				</ScrollView>
			</View>
		)
	}

	if (screen === 'presets') {
		return (
			<View style={s.root}>
				<Header title="Presets" onBack={() => setScreen('list')} />
				<ScrollView contentContainerStyle={s.body}>
					{presets.length === 0 ? <Text style={s.empty}>Nothing saved yet.</Text> : null}
					<View style={s.chips}>
						{presets.map((preset, index) => (
							<View key={`${preset.name}-${index}`} style={s.presetRow}>
								<Chip
									label={preset.name}
									onPress={() => {
										setDraft({ ...preset.profile })
										setScreen('list')
										log(`loaded preset ${preset.name}`)
									}}
								/>
								<Pressable style={s.clear} onPress={() => onDeletePreset(index)}>
									<Text style={s.clearText}>x</Text>
								</Pressable>
							</View>
						))}
					</View>
					{naming ? (
						<View style={s.inputRow}>
							<TextInput
								style={s.input}
								value={presetName}
								placeholder="Preset name"
								placeholderTextColor={DIM}
								onChangeText={setPresetName}
								autoFocus
							/>
							<Pressable
								style={s.inlineAction}
								onPress={() => {
									onSavePreset(presetName, draft)
									setPresetName('')
									setNaming(false)
								}}
							>
								<Text style={s.inlineActionText}>Save</Text>
							</Pressable>
						</View>
					) : (
						<Pressable style={[s.outlined, { marginTop: 16 }]} onPress={() => setNaming(true)}>
							<Text style={s.outlinedText}>Save current as a preset</Text>
						</Pressable>
					)}
				</ScrollView>
			</View>
		)
	}

	/* --------------------------------------------------------- the list -- */

	const nitro = badges.nitroLevel ?? -1

	return (
		<View style={s.root}>
			<View style={s.header}>
				<Pressable style={s.headerSide} onPress={onClose}>
					<Text style={s.headerX}>X</Text>
				</Pressable>
				<Text style={s.headerTitle}>Custom Profile</Text>
				<View style={s.headerSide} />
			</View>

			<ScrollView
				style={s.scroll}
				contentContainerStyle={s.body}
				showsVerticalScrollIndicator
			>
				<Field
					label="Username"
					value={draft.username ?? ''}
					placeholder="my_username_00"
					onChange={value => {
						const lower = value.toLowerCase()
						set({ username: lower.trim() ? lower : undefined })
					}}
					onClear={() => set({ username: undefined })}
				/>
				<Field
					label="Display name"
					value={draft.globalName ?? ''}
					placeholder="My Name"
					onChange={value => set({ globalName: value.trim() ? value : undefined })}
					onClear={() => set({ globalName: undefined })}
				/>
				<Field
					label="Picture"
					value={draft.avatar ?? ''}
					placeholder="Image link"
					onChange={value => set({ avatar: value.trim() || undefined })}
					action={{ text: 'Paste', onPress: () => paste('avatar') }}
					onClear={() => set({ avatar: undefined })}
				/>
				<Field
					label="Banner"
					value={draft.banner ?? ''}
					placeholder="Image link"
					onChange={value => set({ banner: value.trim() || undefined })}
					action={{ text: 'Paste', onPress: () => paste('banner') }}
					onClear={() => set({ banner: undefined })}
				/>
				<Field
					label="Bio"
					value={draft.bio ?? ''}
					placeholder="My description"
					multiline
					onChange={value => set({ bio: value.slice(0, 190) })}
				/>
				<Field
					label="Pronouns"
					value={draft.pronouns ?? ''}
					placeholder="he/him"
					onChange={value => set({ pronouns: value.trim() ? value : undefined })}
					onClear={() => set({ pronouns: undefined })}
				/>

				<Field
					label="Color 1"
					value={toHex(draft.color1)}
					placeholder="#5865F2"
					mono
					mark={<View style={[s.swatch, { backgroundColor: toHex(draft.color1) || BLUE }]} />}
					onChange={value => {
						const clean = value.trim()
						if (!clean) {
							set({ color1: undefined })
							return
						}
						const parsed = parseHex(clean)
						if (parsed !== undefined) set({ color1: parsed })
					}}
					onClear={() => set({ color1: undefined })}
				/>
				<Field
					label="Color 2"
					value={toHex(draft.color2)}
					placeholder="#EB459E"
					mono
					mark={<View style={[s.swatch, { backgroundColor: toHex(draft.color2) || BLUE }]} />}
					onChange={value => {
						const clean = value.trim()
						if (!clean) {
							set({ color2: undefined })
							return
						}
						const parsed = parseHex(clean)
						if (parsed !== undefined) set({ color2: parsed })
					}}
					onClear={() => set({ color2: undefined })}
				/>

				<Section title="Account creation date">
					<View style={s.dateRow}>
						<View style={[s.inputRow, s.dateInput]}>
							<View style={s.mark}>
								<CalendarMark />
							</View>
							<TextInput
								style={s.input}
								value={draft.createdAt ?? ''}
								placeholder="YYYY-MM-DD"
								placeholderTextColor={DIM}
								onChangeText={value => set({ createdAt: value.trim() || undefined })}
								autoCapitalize="none"
								autoCorrect={false}
							/>
						</View>
						<Pressable style={s.delete} onPress={() => set({ createdAt: undefined })}>
							<Text style={s.deleteText}>Delete</Text>
						</Pressable>
					</View>
				</Section>


				<Section title="Badges">
					<View style={s.chips}>
						{Object.entries(badgeArt)
							.filter(([, art]) => typeof art?.url === 'string' && art.url.startsWith('https://'))
							.map(([id, art]) => (
							<Chip
								key={id}
								label={art.description ?? id}
								on={chosen.some(badge => badge.id === id)}
								icon={<Image source={{ uri: art.url }} style={s.chipArt} resizeMode="contain" />}
								onPress={() => toggleBadge(id)}
							/>
						))}
						<Chip label="More badges" onPress={() => setScreen('badges')} />
					</View>
					{Object.keys(badgeArt).length === 0 ? (
						<Text style={s.empty}>
							No badge pictures yet. Open a few profiles and they appear here.
						</Text>
					) : null}
				</Section>

				<Section title="Evolving nitro badge">
					<View style={s.chips}>
						{NITRO.map(level => (
							<Chip
								key={level.label}
								label={level.label}
								on={nitro === level.months}
								icon={<View style={[s.dot, { backgroundColor: level.tint }]} />}
								onPress={() => setBadges({ nitroLevel: level.months })}
							/>
						))}
					</View>
				</Section>

				<Section title="Shop">
					<Field
						label="Avatar decoration"
						value={shop.decoration ?? ''}
						placeholder="asset"
						action={{ text: 'Browse', onPress: () => openShop('shop-decoration') }}
						onChange={value => setShop({ decoration: value.trim() || undefined })}
						onClear={() => setShop({ decoration: undefined })}
					/>
					<Field
						label="Profile effect"
						value={shop.effect ?? ''}
						placeholder="sku id"
						action={{ text: 'Browse', onPress: () => openShop('shop-effect') }}
						onChange={value => setShop({ effect: value.trim() || undefined })}
						onClear={() => setShop({ effect: undefined })}
					/>
					<Field
						label="Profile frame"
						value={shop.frame ?? ''}
						placeholder="sku id"
						action={{ text: 'Browse', onPress: () => openShop('shop-frame') }}
						onChange={value => setShop({ frame: value.trim() || undefined })}
						onClear={() => setShop({ frame: undefined })}
					/>
					<Field
						label="Nameplate"
						value={shop.nameplateSku ?? ''}
						placeholder="sku id"
						action={{ text: 'Browse', onPress: () => openShop('shop-nameplate') }}
						onChange={value => setShop({ nameplateSku: value.trim() || undefined })}
						onClear={() => setShop({ nameplateSku: undefined })}
					/>
					<Field
						label="Nameplate asset"
						value={shop.nameplateAsset ?? ''}
						placeholder="asset"
						onChange={value => setShop({ nameplateAsset: value.trim() || undefined })}
					/>
					<Field
						label="Nameplate palette"
						value={shop.nameplatePalette ?? ''}
						placeholder="crimson"
						onChange={value => setShop({ nameplatePalette: value.trim() || undefined })}
					/>
					<Field
						label="Name style font"
						value={shop.nameFont === undefined ? '' : String(shop.nameFont)}
						placeholder="0"
						onChange={value => {
							const clean = value.replace(/[^0-9]/g, '')
							setShop({ nameFont: clean ? Number.parseInt(clean, 10) : undefined })
						}}
					/>
					<Field
						label="Name style effect"
						value={shop.nameEffect === undefined ? '' : String(shop.nameEffect)}
						placeholder="0"
						onChange={value => {
							const clean = value.replace(/[^0-9]/g, '')
							setShop({ nameEffect: clean ? Number.parseInt(clean, 10) : undefined })
						}}
					/>
				</Section>

				<Section title="Presets">
					<Pressable style={s.outlined} onPress={() => setScreen('presets')}>
						<Text style={s.outlinedText}>
							{presets.length ? `${presets.length} saved` : 'No presets yet'}
						</Text>
					</Pressable>
				</Section>
			</ScrollView>

			<View style={s.footer}>
				<View style={s.footerRow}>
					<Pressable style={s.ghost} onPress={onClose}>
						<Text style={s.ghostText}>Cancel</Text>
					</Pressable>
					<Pressable
						style={[s.ghost, s.danger]}
						onPress={() => setDraft({ color1: 0x5865f2, color2: 0xeb459e })}
					>
						<Text style={s.dangerText}>Reset</Text>
					</Pressable>
					<Pressable style={s.ghost} onPress={onRepair}>
						<Text style={s.ghostText}>Repair</Text>
					</Pressable>
				</View>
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
			<Pressable style={s.headerSide} onPress={onBack}>
				<Text style={s.headerX}>X</Text>
			</Pressable>
			<Text style={s.headerTitle}>{title}</Text>
			<View style={s.headerSide} />
		</View>
	)
}

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: BG },
	header: {
		height: 52,
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: BG,
	},
	headerSide: { width: 48, height: 52, alignItems: 'center', justifyContent: 'center' },
	headerX: { color: TEXT, fontSize: 20 },
	headerTitle: { flex: 1, textAlign: 'center', color: TEXT, fontSize: 20 },
	scroll: { flex: 1 },
	body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 28 },
	label: { color: LABEL, fontSize: 15, marginTop: 18, marginBottom: 8 },
	inputRow: {
		flexDirection: 'row',
		alignItems: 'center',
		height: 56,
		backgroundColor: FIELD,
		borderWidth: 1,
		borderColor: OUTLINE,
		borderRadius: 12,
		paddingHorizontal: 14,
	},
	inputTall: { height: 104, alignItems: 'flex-start', paddingVertical: 12 },
	input: {
		flex: 1,
		color: TEXT,
		fontSize: 16,
		padding: 0,
	},
	inputMultiline: { height: 80, textAlignVertical: 'top' },
	mono: { fontFamily: 'monospace' },
	mark: { marginRight: 10, alignItems: 'center', justifyContent: 'center' },
	swatch: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: '#3a3c42' },
	calendar: {
		width: 18,
		height: 18,
		borderRadius: 4,
		borderWidth: 1.5,
		borderColor: LABEL,
		paddingTop: 4,
	},
	calendarBar: { height: 1.5, backgroundColor: LABEL },
	inlineAction: {
		marginLeft: 8,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
		backgroundColor: '#232428',
	},
	inlineActionText: { color: '#dcddde', fontSize: 13 },
	clear: {
		width: 26,
		height: 26,
		borderRadius: 13,
		backgroundColor: '#2c2e33',
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 8,
	},
	clearText: { color: '#b7bac0', fontSize: 13, lineHeight: 15 },
	section: { marginTop: 26 },
	sectionRule: { height: 1, backgroundColor: OUTLINE, marginBottom: 16 },
	sectionTitle: {
		color: LABEL,
		fontSize: 13,
		letterSpacing: 1.6,
		textTransform: 'uppercase',
		marginBottom: 12,
	},
	dateRow: { flexDirection: 'row', alignItems: 'center' },
	dateInput: { flex: 1 },
	delete: {
		marginLeft: 10,
		height: 56,
		paddingHorizontal: 18,
		borderRadius: 12,
		backgroundColor: RED,
		alignItems: 'center',
		justifyContent: 'center',
	},
	deleteText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		borderWidth: 1,
		borderColor: '#3a3c42',
		borderRadius: 20,
		paddingHorizontal: 11,
		paddingVertical: 8,
	},
	chipOn: { borderColor: BLUE },
	chipIcon: { marginRight: 5 },
	chipArt: { width: 14, height: 14 },
	dot: { width: 10, height: 10, borderRadius: 5 },
	chipText: { color: MUTED, fontSize: 12 },
	chipTextOn: { color: TEXT },
	presetRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	outlined: {
		height: 52,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: '#3a3c42',
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 8,
	},
	outlinedText: { color: TEXT, fontSize: 15 },
	lead: { color: LABEL, fontSize: 14, lineHeight: 20, marginTop: 12, marginBottom: 12 },
	empty: { color: DIM, fontSize: 13, lineHeight: 18, marginTop: 10 },
	footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, backgroundColor: BG },
	footerRow: { flexDirection: 'row', gap: 8 },
	ghost: {
		flex: 1,
		height: 52,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: '#3a3c42',
		alignItems: 'center',
		justifyContent: 'center',
	},
	ghostText: { color: TEXT, fontSize: 15 },
	danger: { backgroundColor: RED, borderColor: RED },
	dangerText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
	save: {
		height: 56,
		borderRadius: 12,
		backgroundColor: BLUE,
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 10,
	},
	saveText: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
})
