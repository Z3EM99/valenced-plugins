/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor: a preview of the profile at the top, the fields under it, and
 * Save at the bottom. Nothing is written until Save is pressed; the preview
 * follows the draft, so what is on screen is what will be saved.
 */
import { Clipboard } from '@react-native-clipboard/clipboard'
import { useMemo, useState } from 'react'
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
import { parseHex, toHex, type Profile } from './store'

const BG = '#000000'
const CARD = '#1a1b1e'
const LINE = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'
const BLUE = '#5865f2'

const QUICK = [
	'#5865F2', '#EB459E', '#57F287', '#FEE75C', '#ED4245', '#F0B429',
	'#8B5CF6', '#00B0F4', '#FFFFFF', '#1A1B1E', '#3BA55D', '#F47FFF',
]

interface Props {
	profile: Profile
	onSave: (profile: Profile) => void
	onClose: () => void
}

function Field(props: {
	label: string
	hint?: string
	value: string
	placeholder?: string
	multiline?: boolean
	onChange: (value: string) => void
	onPaste?: () => void
}) {
	return (
		<View style={s.field}>
			<Text style={s.label}>{props.label}</Text>
			<View style={s.inputRow}>
				<TextInput
					style={[s.input, props.multiline ? s.area : null]}
					value={props.value}
					placeholder={props.placeholder}
					placeholderTextColor="#5c5f66"
					multiline={props.multiline}
					onChangeText={props.onChange}
					autoCapitalize="none"
					autoCorrect={false}
				/>
				{props.onPaste ? (
					<Pressable style={s.side} onPress={props.onPaste}>
						<Text style={s.sideText}>Paste</Text>
					</Pressable>
				) : null}
			</View>
			{props.hint ? <Text style={s.hint}>{props.hint}</Text> : null}
		</View>
	)
}

function ColourRow(props: {
	label: string
	value: number | undefined
	open: boolean
	onToggle: () => void
	onHex: (text: string) => void
	onPick: (hex: string) => void
	onClear: () => void
}) {
	return (
		<View style={s.colourWrap}>
			<View style={s.colourRow}>
				<Pressable
					style={[
						s.swatch,
						{ backgroundColor: toHex(props.value) || '#232428' },
					]}
					onPress={props.onToggle}
				/>
				<TextInput
					style={s.hexInput}
					value={toHex(props.value)}
					placeholder="#5865F2"
					placeholderTextColor="#5c5f66"
					autoCapitalize="characters"
					autoCorrect={false}
					maxLength={7}
					onChangeText={props.onHex}
				/>
				<Pressable style={s.side} onPress={props.onToggle}>
					<Text style={s.sideText}>{props.open ? 'Close' : 'Pick'}</Text>
				</Pressable>
				{props.value !== undefined ? (
					<Pressable style={s.clear} onPress={props.onClear}>
						<Text style={s.clearText}>✕</Text>
					</Pressable>
				) : null}
			</View>
			{props.open ? (
				<View style={s.palette}>
					{QUICK.map(hex => (
						<Pressable
							key={hex}
							style={[s.chip, { backgroundColor: hex }]}
							onPress={() => props.onPick(hex)}
						/>
					))}
				</View>
			) : null}
		</View>
	)
}

export default function Editor({ profile, onSave, onClose }: Props) {
	const [draft, setDraft] = useState<Profile>(profile)
	const [openPalette, setOpenPalette] = useState<'color1' | 'color2' | null>(null)

	const set = (patch: Partial<Profile>) => setDraft(current => ({ ...current, ...patch }))

	const initial = useMemo(() => {
		const source = draft.globalName || draft.username || 'You'
		return source.trim().slice(0, 1).toUpperCase() || 'Y'
	}, [draft.globalName, draft.username])

	const bannerColor = toHex(draft.color1) || toHex(draft.color2) || BLUE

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

	const colourRow = (key: 'color1' | 'color2', label: string) => (
		<ColourRow
			label={label}
			value={draft[key]}
			open={openPalette === key}
			onToggle={() => setOpenPalette(current => (current === key ? null : key))}
			onHex={text => {
				const clean = text.trim()
				if (!clean) {
					set({ [key]: undefined } as Partial<Profile>)
					return
				}
				const value = parseHex(clean)
				if (value !== undefined) set({ [key]: value } as Partial<Profile>)
			}}
			onPick={hex => {
				const value = parseHex(hex)
				if (value !== undefined) set({ [key]: value } as Partial<Profile>)
				setOpenPalette(null)
			}}
			onClear={() => set({ [key]: undefined } as Partial<Profile>)}
		/>
	)

	return (
		<View style={s.root}>
			<View style={s.header}>
				<Text style={s.title}>Custom Profile</Text>
				<Pressable style={s.close} onPress={onClose}>
					<Text style={s.closeText}>✕</Text>
				</Pressable>
			</View>

			<ScrollView style={s.body} contentContainerStyle={s.bodyContent}>
				<View style={s.card}>
					<View style={[s.banner, { backgroundColor: bannerColor }]}>
						{draft.banner ? (
							<Image source={{ uri: draft.banner }} style={s.bannerImage} />
						) : null}
						<View style={s.tag}>
							<Text style={s.tagText}>Preview</Text>
						</View>
					</View>
					<View style={s.profileBody}>
						{draft.avatar ? (
							<Image source={{ uri: draft.avatar }} style={s.avatar} />
						) : (
							<View style={[s.avatar, s.avatarFallback]}>
								<Text style={s.avatarLetter}>{initial}</Text>
							</View>
						)}
						<Text style={s.name} numberOfLines={1}>
							{draft.globalName || draft.username || 'Your name'}
						</Text>
						<Text style={s.username} numberOfLines={1}>
							{draft.username ? `@${draft.username}` : '@username'}
						</Text>
						{draft.pronouns ? (
							<View style={s.pill}>
								<Text style={s.pillText}>{draft.pronouns}</Text>
							</View>
						) : null}
						{draft.bio ? <Text style={s.bio}>{draft.bio}</Text> : null}
					</View>
				</View>

				<Text style={s.section}>Profile</Text>

				<Field
					label="Username"
					value={draft.username ?? ''}
					placeholder="my_username_00"
					onChange={value => set({ username: value.trim() ? value : undefined })}
				/>
				<Field
					label="Display name"
					value={draft.globalName ?? ''}
					placeholder="My Name"
					onChange={value => set({ globalName: value.trim() ? value : undefined })}
				/>
				<Field
					label="Profile picture"
					value={draft.avatar ?? ''}
					placeholder="Image URL…"
					onChange={value => set({ avatar: value.trim() ? value.trim() : undefined })}
					onPaste={() => paste('avatar')}
				/>
				<Field
					label="Banner"
					value={draft.banner ?? ''}
					placeholder="Image URL…"
					onChange={value => set({ banner: value.trim() ? value.trim() : undefined })}
					onPaste={() => paste('banner')}
				/>
				<Field
					label="Bio"
					hint="Up to 190 characters."
					value={draft.bio ?? ''}
					placeholder="My description…"
					multiline
					onChange={value => set({ bio: value.slice(0, 190) })}
				/>
				<Field
					label="Pronouns"
					value={draft.pronouns ?? ''}
					placeholder="he/him"
					onChange={value => set({ pronouns: value.trim() ? value : undefined })}
				/>

				<Text style={s.section}>Colours</Text>
				{colourRow('color1', 'Colour 1')}
				{colourRow('color2', 'Colour 2')}
				<Text style={s.hint}>Two colours make a gradient. One colour is a plain colour.</Text>

				<Text style={s.footnote}>Only you see this profile.</Text>
			</ScrollView>

			<View style={s.footer}>
				<Pressable
					style={s.reset}
					onPress={() => {
						setDraft({})
						setOpenPalette(null)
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

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: BG },
	header: {
		height: 56,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: LINE,
	},
	title: { color: TEXT, fontSize: 19, fontWeight: '700' },
	close: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: CARD,
		alignItems: 'center',
		justifyContent: 'center',
	},
	closeText: { color: '#b7bac0', fontSize: 16 },
	body: { flex: 1 },
	bodyContent: { padding: 16, paddingBottom: 32 },
	card: {
		backgroundColor: CARD,
		borderRadius: 14,
		overflow: 'hidden',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: '#232428',
	},
	banner: { height: 110, justifyContent: 'flex-start', alignItems: 'flex-end' },
	bannerImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
	tag: {
		margin: 8,
		backgroundColor: 'rgba(0,0,0,0.45)',
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 7,
	},
	tagText: { color: '#dcddde', fontSize: 11 },
	profileBody: { paddingHorizontal: 14, paddingBottom: 14 },
	avatar: {
		width: 72,
		height: 72,
		borderRadius: 36,
		marginTop: -36,
		borderWidth: 4,
		borderColor: CARD,
	},
	avatarFallback: {
		backgroundColor: '#f0b429',
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarLetter: { color: '#2b1600', fontSize: 28, fontWeight: '700' },
	name: { color: TEXT, fontSize: 20, fontWeight: '700', marginTop: 8 },
	username: { color: MUTED, fontSize: 13, marginTop: 2 },
	pill: {
		alignSelf: 'flex-start',
		backgroundColor: '#232428',
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 3,
		marginTop: 8,
	},
	pillText: { color: '#c9ccd1', fontSize: 12 },
	bio: { color: '#c9ccd1', fontSize: 13, marginTop: 8, lineHeight: 18 },
	section: {
		color: MUTED,
		fontSize: 12,
		letterSpacing: 1.1,
		textTransform: 'uppercase',
		marginTop: 22,
		marginBottom: 10,
	},
	field: { marginBottom: 14 },
	label: { color: TEXT, fontSize: 14, fontWeight: '600', marginBottom: 6 },
	inputRow: { flexDirection: 'row', alignItems: 'stretch' },
	input: {
		flex: 1,
		height: 46,
		backgroundColor: CARD,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: LINE,
		borderRadius: 9,
		paddingHorizontal: 12,
		color: TEXT,
		fontSize: 14,
	},
	area: { height: 92, paddingTop: 10, textAlignVertical: 'top' },
	side: {
		marginLeft: 8,
		paddingHorizontal: 14,
		backgroundColor: '#232428',
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sideText: { color: '#dcddde', fontSize: 13 },
	hint: { color: MUTED, fontSize: 11, marginTop: 6 },
	colourWrap: { marginBottom: 10 },
	colourRow: { flexDirection: 'row', alignItems: 'center' },
	swatch: {
		width: 32,
		height: 32,
		borderRadius: 16,
		borderWidth: 1,
		borderColor: LINE,
	},
	hexInput: {
		flex: 1,
		height: 44,
		marginLeft: 10,
		backgroundColor: CARD,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: LINE,
		borderRadius: 9,
		paddingHorizontal: 12,
		color: TEXT,
		fontSize: 14,
		fontFamily: 'monospace',
	},
	clear: {
		marginLeft: 8,
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: '#232428',
		alignItems: 'center',
		justifyContent: 'center',
	},
	clearText: { color: '#b7bac0', fontSize: 13 },
	palette: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
		marginTop: 10,
		padding: 10,
		backgroundColor: CARD,
		borderRadius: 9,
	},
	chip: { width: 34, height: 34, borderRadius: 17 },
	footnote: { color: MUTED, fontSize: 12, marginTop: 18 },
	footer: {
		flexDirection: 'row',
		gap: 10,
		padding: 16,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: LINE,
		backgroundColor: '#0a0a0c',
	},
	reset: {
		flex: 1,
		height: 48,
		borderRadius: 10,
		backgroundColor: '#1f2024',
		alignItems: 'center',
		justifyContent: 'center',
	},
	resetText: { color: TEXT, fontSize: 15, fontWeight: '600' },
	save: {
		flex: 2,
		height: 48,
		borderRadius: 10,
		backgroundColor: BLUE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	saveText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
})
