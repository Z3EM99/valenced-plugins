/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { useEffect, useRef, useState } from 'react'
import {
	Dimensions,
	Image,
	Modal,
	PanResponder,
	Pressable,
	Text as RNText,
	ScrollView,
	StyleSheet,
	Switch,
	TextInput,
	View,
} from 'react-native'
import { hexToHsl, hueHex, lightOf, wheelWash } from './colour'
import { iconName } from './icons'
import { swatchSize, wheelSize } from './layout'
import { onColour, paintColour } from './live'
import { copyLog, log } from './log'
import {
	bind,
	MAX_CYCLE,
	MIN_CYCLE,
	update,
	updateUsernames,
	useSettings,
	withBlockedDm,
	withBlockedServer,
	withPerson,
} from './store'
import { WHEEL_URI } from './wheel'
import type { PluginApi } from '@valenced/plugins/types'
import type { ReactNode } from 'react'
import type {
	ApplyTo,
	Chats,
	Mode,
	Person,
	Settings,
	UsernameWhere,
} from './store'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet. Every design component is therefore
 * resolved when the screen draws, not when the module is evaluated.
 */
const design = () => (valenced as any).discord.design.Design

const Page = (props: { children?: ReactNode }) => {
	const RealPage = (valenced as any).components.Page
	return <RealPage {...props} />
}

const Text = (props: any) => {
	const Real = design().Text
	return <Real {...props} />
}

const Slider = (props: any) => {
	const Real = design().Slider
	return <Real {...props} />
}

const TableRow = (props: any) => {
	const Real = design().TableRow
	return <Real {...props} />
}

const TableRowGroup = (props: any) => {
	const Real = design().TableRowGroup
	return <Real {...props} />
}

const TableRowAssetIcon = (props: any) => {
	const Real = (valenced as any).components.TableRowAssetIcon
	return <Real {...props} />
}

const QUICK: Array<[string, string]> = [
	['#F2F3F5', 'White'],
	['#57F287', 'Mint'],
	['#5DADEC', 'Sky'],
	['#A78BFA', 'Violet'],
	['#FF7EB6', 'Rose'],
	['#FEE75C', 'Amber'],
	['#F0A46B', 'Peach'],
]

const penIcon = iconName(['PaintbrushIcon', 'PencilIcon', 'PaintPaletteIcon'])
const blockIcon = iconName([
	'CircleSlashIcon',
	'SlashIcon',
	'NoEntryIcon',
	'EyeSlashIcon',
	'BanIcon',
])
const peopleIcon = iconName([
	'UsersIcon',
	'UserIcon',
	'UserStatusIcon',
	'PeopleIcon',
])

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	// A settings screen that throws takes the whole plugin row down with it.
	try {
		return <SettingsScreen api={api} />
	} catch (error) {
		return (
			<Page>
				<View style={styles.page}>
					<RNText style={styles.errorTitle}>Custom Text Color</RNText>
					<RNText style={styles.errorText}>
						The settings screen could not be drawn: {String(error)}
					</RNText>
				</View>
			</Page>
		)
	}
}

function SettingsScreen({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	// Bound after the first draw, so drawing the screen never writes anything.
	useEffect(() => {
		if (api?.jsonStorage) bind(api.jsonStorage)
	}, [api])
	const settings = useSettings()
	const [sheet, setSheet] = useState(false)
	const [peopleSheet, setPeopleSheet] = useState(false)
	const [namesSheet, setNamesSheet] = useState(false)
	const [namesPeople, setNamesPeople] = useState(false)
	const [blacklist, setBlacklist] = useState(false)

	// The blacklist is a page of its own: it can grow to every server he is in,
	// and a list that long belongs on a screen that scrolls, not in a sheet.
	if (blacklist) {
		return (
			<BlacklistPage settings={settings} onBack={() => setBlacklist(false)} />
		)
	}

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<Preview settings={settings} />

					<View style={styles.group}>
						<Text variant="body-xs/semibold" color="text-muted">
							STYLE
						</Text>
						<View style={styles.pills}>
							{(['solid', 'rainbow'] as Mode[]).map(mode => (
								<Pressable
									key={mode}
									onPress={() => update({ mode })}
									style={[styles.pill, settings.mode === mode && styles.pillOn]}
								>
									<Text
										variant="body-sm/semibold"
										color={
											settings.mode === mode ? 'text-default' : 'text-muted'
										}
									>
										{mode === 'solid' ? 'Solid' : 'Per message'}
									</Text>
								</Pressable>
							))}
						</View>
					</View>

					{settings.mode === 'solid' ? (
						<SolidColour settings={settings} onOpen={() => setSheet(true)} />
					) : (
						<CycleSettings settings={settings} />
					)}

					<Choice
						title="APPLY TO"
						options={[
							['all', 'All messages', 'Everyone in the chat'],
							['mine', 'Only my messages', 'The messages you send'],
						]}
						value={settings.applyTo}
						onPick={applyTo => update({ applyTo: applyTo as ApplyTo })}
					/>

					<Choice
						title="CHATS"
						options={[
							['all', 'Every chat', 'Servers, DMs and group DMs'],
							['servers', 'Servers only', "DMs stay Discord's colour"],
							['dms', 'DMs only', "Servers stay Discord's colour"],
						]}
						value={settings.chats}
						onPick={chats => update({ chats: chats as Chats })}
					/>

					<UsernameSection
						settings={settings}
						onOpenColours={() => setNamesSheet(true)}
						onOpenPeople={() => setNamesPeople(true)}
					/>

					<View style={styles.note}>
						<Text variant="body-sm/medium" color="text-muted">
							Discord draws a message in one colour, so Per message runs from
							message to message. If Speech Bubbles is on, it sets the text
							colour itself and this plugin will not show until its text colour
							is off.
						</Text>
					</View>

					<TableRowGroup>
						<TableRow
							icon={penIcon ? <TableRowAssetIcon name={penIcon} /> : undefined}
							label="Copy log"
							subLabel="Puts the plugin's recent lines on the clipboard"
							onPress={copyLog}
						/>
					</TableRowGroup>

					<TableRowGroup>
						<TableRow
							icon={
								peopleIcon ? <TableRowAssetIcon name={peopleIcon} /> : undefined
							}
							label="Customise a colour for each person"
							subLabel={
								settings.people.length === 0
									? 'None yet'
									: settings.people.length === 1
										? '1 person has their own colour'
										: `${settings.people.length} people have their own colour`
							}
							onPress={() => setPeopleSheet(true)}
						/>
					</TableRowGroup>

					<TableRowGroup>
						<TableRow
							icon={
								blockIcon ? <TableRowAssetIcon name={blockIcon} /> : undefined
							}
							label="Blacklist"
							subLabel={blacklistLabel(settings)}
							onPress={() => setBlacklist(true)}
						/>
					</TableRowGroup>
				</View>
			</ScrollView>

			<ColourSheet
				open={sheet}
				settings={settings}
				onClose={() => setSheet(false)}
			/>

			<ColourSheet
				open={namesSheet}
				settings={settings}
				colour={settings.usernames.colour}
				onChange={hex =>
					updateUsernames({
						colour: hex,
						hue: hexToHsl(hex).hue,
						sat: hexToHsl(hex).sat,
					})
				}
				onClose={() => setNamesSheet(false)}
			/>

			<PeopleSheet
				open={peopleSheet}
				settings={settings}
				onClose={() => setPeopleSheet(false)}
			/>

			<PeopleSheet
				open={namesPeople}
				settings={settings}
				target="username"
				onClose={() => setNamesPeople(false)}
			/>
		</Page>
	)
}

/** The account this phone is signed in as, so the preview is the user's own. */
function profile(): { name: string; avatar?: string; initial: string } {
	try {
		const user = (
			Stores as unknown as {
				UserStore?: { getCurrentUser?: () => any }
			}
		)?.UserStore?.getCurrentUser?.()
		const name: string = user?.globalName || user?.username || 'You'
		const hash: string | undefined = user?.avatar ?? undefined
		const avatar =
			hash && user?.id
				? `https://cdn.discordapp.com/avatars/${user.id}/${hash}.${
						hash.startsWith('a_') ? 'gif' : 'png'
					}?size=64`
				: undefined
		return { name, avatar, initial: name.trim().charAt(0).toUpperCase() || 'Y' }
	} catch {
		return { name: 'You', avatar: undefined, initial: 'Y' }
	}
}

/** The colour a message would take, drawn in the plugin's own colours. */
function Preview({ settings }: { settings: Settings }) {
	const me = profile()
	const solid = settings.mode === 'solid'
	const lines = solid
		? [settings.colour]
		: [0, 1, 2].map(step => hueHex((step * 360) / Math.max(1, settings.cycle)))
	// The first line is the one a drag on the wheel repaints, straight onto its
	// own view, so it changes while the finger is still moving.
	const firstLine = useRef<any>(null)
	useEffect(() => {
		if (!solid) return
		return onColour(hex => {
			firstLine.current?.setNativeProps?.({ style: { color: hex } })
		})
	}, [solid])

	return (
		<View style={styles.preview}>
			<View style={styles.previewRow}>
				{me.avatar ? (
					<Image source={{ uri: me.avatar }} style={styles.avatarImage} />
				) : (
					<View style={[styles.avatar, { backgroundColor: '#5865F2' }]}>
						<RNText style={styles.avatarText}>{me.initial}</RNText>
					</View>
				)}
				<View style={styles.previewBody}>
					<View style={styles.previewName}>
						<RNText style={styles.name}>{me.name}</RNText>
						<RNText style={styles.time}>Today at 2:14 AM</RNText>
					</View>
					<RNText
						ref={firstLine}
						style={[styles.previewText, { color: lines[0] }]}
					>
						Good morning! Are we still on for tonight?
					</RNText>
					{lines.slice(1).map((colour, index) => (
						<RNText
							key={colour + index}
							style={[styles.previewText, { color: colour, marginTop: 6 }]}
						>
							{index === 0
								? 'Yes, nine works for me.'
								: "I'll book the table then."}
						</RNText>
					))}
				</View>
			</View>
		</View>
	)
}

/** The quick colours, the wheel button and brightness, shared by both colour sections. */
function ColourControls({
	light,
	chosen,
	onPick,
	onBrightness,
	onOpen,
}: {
	light: number
	/** The colour in use, so its swatch is ringed. */
	chosen: string
	onPick: (hex: string, hue: number, sat: number) => void
	onBrightness: (light: number) => void
	onOpen: () => void
}) {
	const [rowWidth, setRowWidth] = useState(0)
	const size = swatchSize(rowWidth, Dimensions.get('window').width)
	// Every colour shown here is drawn at the brightness in use, so a swatch shows
	// the colour a tap would really give.
	const wash = wheelWash(light)

	return (
		<>
			<View
				style={styles.swatchRow}
				onLayout={event => setRowWidth(event.nativeEvent.layout.width)}
			>
				{QUICK.map(([hex, name]) => {
					const hsl = hexToHsl(hex)
					const shown = hueHex(hsl.hue, hsl.sat, light)
					return (
						<Pressable
							key={hex}
							accessibilityLabel={name}
							onPress={() => onPick(shown, hsl.hue, hsl.sat)}
							style={[
								styles.swatch,
								{
									width: size,
									height: size,
									borderRadius: size / 2,
									backgroundColor: shown,
								},
								shown === chosen && styles.swatchOn,
							]}
						/>
					)
				})}
				{/* Always ringed, so it reads as the control that opens the wheel. */}
				<Pressable
					accessibilityLabel="All colours"
					onPress={onOpen}
					style={[
						styles.wheelButton,
						{ width: size, height: size, borderRadius: size / 2 },
					]}
				>
					<Image
						source={{ uri: WHEEL_URI }}
						style={styles.wheelImage}
						resizeMode="cover"
					/>
					{wash.opacity > 0 ? (
						<View
							pointerEvents="none"
							style={[
								styles.wheelWash,
								{
									borderRadius: size / 2,
									backgroundColor: wash.colour,
									opacity: wash.opacity,
								},
							]}
						/>
					) : null}
				</Pressable>
			</View>
			<View style={styles.brightness}>
				<View style={styles.sliderHeader}>
					<Text variant="body-sm/semibold" color="text-default">
						Brightness
					</Text>
					<Text variant="body-sm/medium" color="text-muted">
						{String(light)}
					</Text>
				</View>
				<Slider
					value={light}
					step={1}
					minimumValue={0}
					maximumValue={100}
					minValue={0}
					maxValue={100}
					onValueChange={(value: number) => onBrightness(value)}
					onChange={(value: number) => onBrightness(value)}
					accessibilityLabel="Brightness"
				/>
			</View>
		</>
	)
}

function SolidColour({
	settings,
	onOpen,
}: {
	settings: Settings
	onOpen: () => void
}) {
	// Brightness is the lightness of the colour in use.
	const light = Math.round(lightOf(settings))
	const chosen = settings.colour.toUpperCase()

	return (
		<View style={styles.group}>
			<Text variant="body-xs/semibold" color="text-muted">
				COLOUR
			</Text>
			<ColourControls
				light={light}
				chosen={chosen}
				onPick={(hex, hue, sat) => update({ colour: hex, hue, sat })}
				onBrightness={value => update({ colour: withLight(settings, value) })}
				onOpen={onOpen}
			/>
			<View style={styles.currentRow}>
				<Text variant="body-sm/medium" color="text-muted">
					Current colour
				</Text>
				<RNText style={styles.hexValue}>{settings.colour}</RNText>
				<View style={[styles.hexChip, { backgroundColor: settings.colour }]} />
			</View>
		</View>
	)
}

/**
 * The username colours: their own switch, their own colour and their own list of
 * people, kept apart from the message text so one never changes the other.
 */
function UsernameSection({
	settings,
	onOpenColours,
	onOpenPeople,
}: {
	settings: Settings
	onOpenColours: () => void
	onOpenPeople: () => void
}) {
	const names = settings.usernames
	const hsl = hexToHsl(names.colour)
	const light = Math.round(hsl.light)
	const chosen = names.colour.toUpperCase()
	const people = names.people.length

	return (
		<View style={styles.group}>
			<Text variant="body-xs/semibold" color="text-muted">
				USERNAMES
			</Text>
			<View style={styles.card}>
				<View style={styles.switchRow}>
					<View style={styles.choiceText}>
						<Text variant="body-md/medium" color="text-default">
							Colour usernames
						</Text>
						<Text variant="body-sm/medium" color="text-muted">
							Names take a colour of their own in the chat list, the chat header
							and on messages. Only you see it.
						</Text>
					</View>
					<Switch
						value={names.enabled}
						onValueChange={(value: boolean) =>
							updateUsernames({ enabled: value })
						}
						trackColor={{ false: '#3f4147', true: '#5865f2' }}
						thumbColor="#ffffff"
					/>
				</View>
			</View>

			{names.enabled ? (
				<>
					<View style={styles.group}>
						<Text variant="body-xs/semibold" color="text-muted">
							NAME COLOUR
						</Text>
						<ColourControls
							light={light}
							chosen={chosen}
							onPick={(hex, hue, sat) =>
								updateUsernames({ colour: hex, hue, sat })
							}
							onBrightness={value =>
								updateUsernames({
									colour: hueHex(hsl.hue, hsl.sat, value),
								})
							}
							onOpen={onOpenColours}
						/>
						<View style={styles.currentRow}>
							<Text variant="body-sm/medium" color="text-muted">
								Current colour
							</Text>
							<RNText style={styles.hexValue}>{chosen}</RNText>
							<View style={[styles.hexChip, { backgroundColor: chosen }]} />
						</View>
					</View>

					<Choice
						title="WHERE"
						options={[
							['all', 'DMs and servers', 'Every name you see'],
							['dms', 'DMs only', "Servers keep Discord's role colours"],
						]}
						value={names.where}
						onPick={where => updateUsernames({ where: where as UsernameWhere })}
					/>

					<TableRowGroup>
						<TableRow
							icon={
								peopleIcon ? <TableRowAssetIcon name={peopleIcon} /> : undefined
							}
							label="A colour for each person"
							subLabel={
								people === 0
									? 'None yet'
									: people === 1
										? '1 person has a name colour'
										: `${people} people have a name colour`
							}
							onPress={onOpenPeople}
						/>
					</TableRowGroup>
				</>
			) : null}
		</View>
	)
}

/** The colour in use, moved to another brightness without losing its hue. */
function withLight(settings: Settings, light: number): string {
	return hueHex(settings.hue, settings.sat, light)
}

/** Brightness, as a slider on the settings screen. One number for every mode. */
/** Brightness on its own, for the per message mode, where no swatch row is shown. */
function Brightness({ settings }: { settings: Settings }) {
	const light = Math.round(lightOf(settings))
	return (
		<View style={styles.brightness}>
			<View style={styles.sliderHeader}>
				<Text variant="body-sm/semibold" color="text-default">
					Brightness
				</Text>
				<Text variant="body-sm/medium" color="text-muted">
					{String(light)}
				</Text>
			</View>
			<Slider
				value={light}
				step={1}
				minimumValue={0}
				maximumValue={100}
				minValue={0}
				maxValue={100}
				onValueChange={(value: number) =>
					update({ colour: withLight(settings, value) })
				}
				onChange={(value: number) =>
					update({ colour: withLight(settings, value) })
				}
				accessibilityLabel="Brightness"
			/>
		</View>
	)
}

function CycleSettings({ settings }: { settings: Settings }) {
	return (
		<View style={styles.group}>
			<Text variant="body-xs/semibold" color="text-muted">
				PER MESSAGE
			</Text>
			<View style={styles.card}>
				<View style={styles.sliderHeader}>
					<Text variant="body-sm/semibold" color="text-default">
						Cycle
					</Text>
					<Text variant="body-sm/medium" color="text-muted">
						{String(settings.cycle)}
					</Text>
				</View>
				<Slider
					value={settings.cycle}
					step={1}
					minimumValue={MIN_CYCLE}
					maximumValue={MAX_CYCLE}
					minValue={MIN_CYCLE}
					maxValue={MAX_CYCLE}
					onValueChange={(cycle: number) => update({ cycle })}
					onChange={(cycle: number) => update({ cycle })}
					accessibilityLabel="Cycle"
				/>
			</View>
			<Brightness settings={settings} />
			<Text variant="body-sm/medium" color="text-muted">
				Each message takes the next colour, and the wheel starts again after
				this many messages.
			</Text>
		</View>
	)
}

/** The colour wheel, in a sheet over the page, with a brightness slider under it. */
function ColourSheet({
	open,
	settings,
	onClose,
	colour,
	onChange,
}: {
	open: boolean
	settings: Settings
	onClose: () => void
	/** The colour to open on, when it is not the message text colour. */
	colour?: string
	/** Where a picked colour goes, when it is not the message text colour. */
	onChange?: (hex: string) => void
}) {
	return (
		<Modal
			visible={open}
			transparent
			animationType="slide"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			<View style={styles.backdrop}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
				<View style={styles.sheet}>
					<View style={styles.handle} />
					<View style={styles.sheetHead}>
						<Text variant="body-lg/semibold" color="text-default">
							Colour
						</Text>
						<Pressable onPress={onClose} accessibilityLabel="Done">
							<Text variant="body-md/medium" color="text-muted">
								Done
							</Text>
						</Pressable>
					</View>
					<ScrollView style={styles.sheetScroll}>
						{/* Rebuilt on each open, so it starts from the colour in use. */}
						{open ? (
							<Wheel settings={settings} colour={colour} onChange={onChange} />
						) : null}
					</ScrollView>
				</View>
			</View>
		</Modal>
	)
}

interface Readout {
	/** Hands the readout a colour: at most one frame is ever pending. */
	set(hex: string): void
	/** Drops any pending frame and goes back to following the colour prop. */
	settle(): void
}

/**
 * The hex code and the chip under the wheel, in their own component so a drag can
 * move them without redrawing the wheel. A drag hands them a colour and they paint
 * on the next frame, with never more than one frame waiting.
 */
function ColourReadout({
	api,
	colour,
	typing,
	draft,
	onDraft,
	onApply,
	onType,
	paint = true,
}: {
	api: Readout
	colour: string
	typing: boolean
	draft: string
	onDraft: (text: string) => void
	onApply: () => void
	onType: () => void
	/** False when this wheel edits something other than the message text colour. */
	paint?: boolean
}) {
	const [live, setLive] = useState<string | null>(null)
	// 0 means no frame is waiting, so only ever one is in flight.
	const frame = useRef(0)
	const next = useRef<string>(colour)

	api.set = (hex: string) => {
		next.current = hex
		if (frame.current !== 0) return
		frame.current = requestAnimationFrame(() => {
			frame.current = 0
			const shown = next.current
			setLive(shown)
			if (paint) paintColour(shown)
		})
	}
	api.settle = () => {
		if (frame.current !== 0) {
			cancelAnimationFrame(frame.current)
			frame.current = 0
		}
		setLive(null)
	}

	const shown = live ?? colour

	return (
		<>
			{typing ? (
				<View style={styles.codeField}>
					<TextInput
						value={draft}
						onChangeText={onDraft}
						onSubmitEditing={onApply}
						autoFocus
						autoCapitalize="characters"
						autoCorrect={false}
						maxLength={7}
						placeholder="#RRGGBB"
						placeholderTextColor="#949ba4"
						style={styles.codeInput}
					/>
					<Pressable
						onPress={onApply}
						style={styles.codeApply}
						accessibilityLabel="Apply colour code"
					>
						<Text variant="body-sm/semibold" color="text-default">
							Apply
						</Text>
					</Pressable>
				</View>
			) : (
				<Pressable
					onPress={onType}
					style={styles.codeButton}
					accessibilityLabel="Type a colour code"
				>
					<Text variant="body-sm/medium" color="text-default">
						Type a colour code
					</Text>
					<RNText style={styles.codeHint}>{shown}</RNText>
				</Pressable>
			)}

			<View style={styles.currentRow}>
				<Text variant="body-sm/medium" color="text-muted">
					Current colour
				</Text>
				<RNText style={styles.hexValue}>{shown}</RNText>
				<View style={[styles.hexChip, { backgroundColor: shown }]} />
			</View>
		</>
	)
}

function Wheel({
	settings,
	colour,
	onChange,
}: {
	settings: Settings
	/** The colour the wheel opens on, when it is not the page's own colour. */
	colour?: string
	/** Where a picked colour goes, when it is not the page's own colour. */
	onChange?: (hex: string) => void
}) {
	const chosen = colour ?? settings.colour
	const start = hexToHsl(chosen)
	// The sheet opens on the brightness in use, which is the same number the
	// settings screen shows: one control, one value, in both places.
	const opened = Math.round(hexToHsl(chosen).light)
	const [hue, setHue] = useState(start.hue)
	const [sat, setSat] = useState(start.sat)
	const [light, setLight] = useState(opened)
	const [typing, setTyping] = useState(false)
	const [draft, setDraft] = useState(chosen)
	const [sheetWidth, setSheetWidth] = useState(0)
	// The ring is held back until the wheel has been measured, so it never shows
	// in the corner for a frame.
	const [placed, setPlaced] = useState(false)

	const window = Dimensions.get('window')
	const size = wheelSize(sheetWidth, window.width, window.height)
	const radius = size / 2

	// React does not draw the ring. Its place and its fill are written straight
	// onto the view from the touch handler, so no redraw, no state update and no
	// save can sit between the finger and the ring.
	const readout = useRef<Readout>({ set: () => {}, settle: () => {} }).current
	const ring = useRef<any>(null)
	const ringStyle = useRef<any>({
		transform: [{ translateX: 0 }, { translateY: 0 }],
	}).current
	const live = useRef({ hue: start.hue, sat: start.sat, light: opened })
	const saveTimer = useRef<any>(null)
	const pending = useRef(chosen)
	// Drag timing, so a drag can be checked on the phone itself.
	const drag = useRef({ moves: 0, last: 0, worst: 0 })

	/** Puts the ring where a hue and a saturation sit on the wheel, right now. */
	const place = (nextHue: number, nextSat: number) => {
		if (!size) return
		const radians = (nextHue * Math.PI) / 180
		// Kept just inside the rim, so the ring stays whole at full saturation.
		const distance = Math.min(radius - 11, radius * (nextSat / 100))
		const x = radius + Math.cos(radians) * distance - 11
		const y = radius + Math.sin(radians) * distance - 11
		// The style object keeps the same identity, so a redraw never rewrites it.
		ringStyle.transform[0].translateX = x
		ringStyle.transform[1].translateY = y
		ring.current?.setNativeProps?.({
			style: {
				transform: [{ translateX: x }, { translateY: y }],
				backgroundColor: hueHex(nextHue, nextSat, live.current.light),
			},
		})
	}

	/** Saves the colour once the finger has been still for a moment. */
	const save = (hex: string) => {
		if (onChange) onChange(hex)
		else update({ colour: hex })
	}

	const saveSoon = (hex: string) => {
		pending.current = hex
		if (saveTimer.current) clearTimeout(saveTimer.current)
		saveTimer.current = setTimeout(() => {
			saveTimer.current = null
			save(pending.current)
		}, 160)
	}

	const saveNow = (hex: string) => {
		if (saveTimer.current) {
			clearTimeout(saveTimer.current)
			saveTimer.current = null
		}
		pending.current = hex
		save(hex)
	}

	/** A colour from the slider or a typed code: the ring jumps, the readouts follow. */
	const pick = (nextHue: number, nextSat: number, nextLight: number) => {
		live.current = { hue: nextHue, sat: nextSat, light: nextLight }
		place(nextHue, nextSat)
		setHue(nextHue)
		setSat(nextSat)
		setLight(nextLight)
		saveSoon(hueHex(nextHue, nextSat, nextLight))
	}

	/** A typed #RRGGBB becomes the colour, and the wheel moves to it. */
	const applyDraft = () => {
		const code = draft.trim().toUpperCase()
		const hex = code.startsWith('#') ? code : `#${code}`
		if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
			setDraft(hueHex(live.current.hue, live.current.sat, live.current.light))
			return
		}
		const next = hexToHsl(hex)
		setDraft(hex)
		pick(next.hue, next.sat, Math.min(100, Math.max(0, next.light)))
		saveNow(hex)
	}

	// The first ring position needs the measured wheel, which only exists once the
	// sheet has been laid out.
	useEffect(() => {
		if (!size) return
		place(live.current.hue, live.current.sat)
		setPlaced(true)
	}, [size])

	// The wheel takes the whole gesture, so the ring follows the finger while it
	// drags. Both handlers live in refs so they always see the current values.
	const dragRef = useRef<(x: number, y: number) => void>(() => {})
	dragRef.current = (x: number, y: number) => {
		if (!size) return
		const dx = x - radius
		const dy = y - radius
		const nextHue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
		const nextSat = Math.min(1, Math.hypot(dx, dy) / radius) * 100
		live.current = { hue: nextHue, sat: nextSat, light: live.current.light }
		// One write to the view and nothing else: no state, no redraw, no save.
		place(nextHue, nextSat)
		// The hex and the preview get the same colour on the next frame, with at
		// most one frame in flight, so they move with the finger too.
		readout.set(hueHex(nextHue, nextSat, live.current.light))
		const now = Date.now()
		if (drag.current.last) {
			const gap = now - drag.current.last
			if (gap > drag.current.worst) drag.current.worst = gap
		}
		drag.current.last = now
		drag.current.moves++
	}
	const finishRef = useRef<() => void>(() => {})
	finishRef.current = () => {
		const next = live.current
		place(next.hue, next.sat)
		readout.settle()
		setHue(next.hue)
		setSat(next.sat)
		saveNow(hueHex(next.hue, next.sat, next.light))
		if (drag.current.moves > 1) {
			log(
				`wheel drag: ${drag.current.moves} moves, worst gap ${drag.current.worst}ms`,
			)
		}
		drag.current = { moves: 0, last: 0, worst: 0 }
	}
	const responder = useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onStartShouldSetPanResponderCapture: () => true,
			onMoveShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponderCapture: () => true,
			onPanResponderGrant: event =>
				dragRef.current(
					event.nativeEvent.locationX,
					event.nativeEvent.locationY,
				),
			onPanResponderMove: event =>
				dragRef.current(
					event.nativeEvent.locationX,
					event.nativeEvent.locationY,
				),
			onPanResponderRelease: () => finishRef.current(),
			onPanResponderTerminate: () => finishRef.current(),
		}),
	).current

	// One hex for the readouts, and the wash that shows this brightness on the wheel.
	const hex = hueHex(hue, sat, light)
	const wash = wheelWash(light)

	return (
		<View onLayout={event => setSheetWidth(event.nativeEvent.layout.width)}>
			<View
				{...responder.panHandlers}
				accessibilityLabel="Colour wheel"
				style={[
					styles.wheelBig,
					{ width: size, height: size, borderRadius: size / 2 },
				]}
			>
				<Image
					source={{ uri: WHEEL_URI }}
					style={styles.wheelBigImage}
					resizeMode="cover"
				/>
				{wash.opacity > 0 ? (
					<View
						pointerEvents="none"
						style={[
							styles.wheelWash,
							{
								borderRadius: size / 2,
								backgroundColor: wash.colour,
								opacity: wash.opacity,
							},
						]}
					/>
				) : null}
				{placed ? (
					<View
						ref={ring}
						pointerEvents="none"
						style={[styles.marker, ringStyle]}
					/>
				) : null}
			</View>

			<View style={styles.brightness}>
				<View style={styles.sliderHeader}>
					<Text variant="body-sm/semibold" color="text-default">
						Brightness
					</Text>
					<Text variant="body-sm/medium" color="text-muted">
						{String(light)}
					</Text>
				</View>
				<Slider
					value={light}
					step={1}
					minimumValue={0}
					maximumValue={100}
					minValue={0}
					maxValue={100}
					onValueChange={(value: number) => pick(hue, sat, value)}
					onChange={(value: number) => pick(hue, sat, value)}
					accessibilityLabel="Brightness"
				/>
			</View>

			<ColourReadout
				api={readout}
				paint={onChange == null}
				colour={hex}
				typing={typing}
				draft={draft}
				onDraft={setDraft}
				onApply={applyDraft}
				onType={() => {
					setDraft(hex)
					setTyping(true)
				}}
			/>
		</View>
	)
}

/** A person Discord already knows about, for the search. */
interface KnownUser {
	id: string
	name: string
	handle?: string
	avatar?: string
}

const CDN = 'https://cdn.discordapp.com'

/** The avatar URL for a user id and avatar hash, in the shape the client uses. */
function avatarUrl(id: string, hash?: string | null): string | undefined {
	if (!id || !hash) return undefined
	const ext = hash.startsWith('a_') ? 'gif' : 'png'
	return `${CDN}/avatars/${id}/${hash}.${ext}?size=96`
}

/** A user as Discord holds them, for the fields the client fills in itself. */
function cachedUser(id: string): any {
	try {
		const users = (
			Stores as unknown as {
				UserStore?: { getUser?: (userId: string) => any }
			}
		)?.UserStore
		return users?.getUser?.(id)
	} catch {
		return undefined
	}
}

/** The avatar hash on a user record, whichever name this build gives it. */
function hashOf(user: any): string | undefined {
	const hash = user?.avatar ?? user?.avatarHash
	return typeof hash === 'string' && hash ? hash : undefined
}

/**
 * The picture for a person, from the hash the sheet holds or from the cache,
 * and from the client's own avatar URL when the record can make one.
 */
function personAvatar(id: string, hash?: string): string | undefined {
	const saved = avatarUrl(id, hash)
	if (saved) return saved
	const user = cachedUser(id)
	try {
		if (typeof user?.getAvatarURL === 'function') {
			const url = user.getAvatarURL(undefined, 96, false)
			if (typeof url === 'string' && url) return url
		}
	} catch {
		// Fall back to the hash.
	}
	return avatarUrl(id, hashOf(user))
}

/** Everyone Discord has cached on this phone, friends first. */
function knownUsers(): KnownUser[] {
	try {
		const stores = Stores as unknown as {
			UserStore?: {
				getCurrentUser?: () => any
				getUsers?: () => Record<string, any>
			}
			RelationshipStore?: { getFriendIDs?: () => string[] }
		}
		const me = stores?.UserStore?.getCurrentUser?.()?.id
		const all = stores?.UserStore?.getUsers?.() ?? {}
		const friends = new Set<string>(
			stores?.RelationshipStore?.getFriendIDs?.() ?? [],
		)
		const list: KnownUser[] = []
		for (const user of Object.values(all)) {
			const id: string | undefined = user?.id
			if (!id || id === me || user?.bot) continue
			const name: string = user?.globalName || user?.username || 'Unknown'
			list.push({
				id,
				name,
				handle: user?.username ? `@${user.username}` : undefined,
				avatar: hashOf(user),
			})
		}
		list.sort((a, b) => {
			const friend = Number(friends.has(b.id)) - Number(friends.has(a.id))
			return friend !== 0 ? friend : a.name.localeCompare(b.name)
		})
		return list
	} catch {
		return []
	}
}

/** One person in the search results, or one already given a colour. */
function PersonLine({
	user,
	avatar,
	colour,
	onPress,
	onRemove,
}: {
	user: KnownUser
	/** The picture to draw, already resolved for this person. */
	avatar?: string
	colour?: string
	onPress: () => void
	onRemove?: () => void
}) {
	return (
		<Pressable
			onPress={onPress}
			style={styles.personRow}
			accessibilityLabel={user.name}
		>
			{avatar ? (
				<Image source={{ uri: avatar }} style={styles.personAvatar} />
			) : (
				<View style={[styles.personAvatar, styles.personInitial]}>
					<RNText style={styles.personInitialText}>
						{user.name.trim().charAt(0).toUpperCase() || '?'}
					</RNText>
				</View>
			)}
			<View style={styles.personText}>
				<Text variant="body-md/medium" color="text-default">
					{user.name}
				</Text>
				{user.handle ? (
					<Text variant="body-sm/medium" color="text-muted">
						{user.handle}
					</Text>
				) : null}
			</View>
			{colour ? (
				<View style={[styles.personDot, { backgroundColor: colour }]} />
			) : null}
			{onRemove ? (
				<Pressable
					onPress={onRemove}
					style={styles.personRemove}
					accessibilityLabel={`Remove the colour for ${user.name}`}
					hitSlop={10}
				>
					<RNText style={styles.personRemoveText}>✕</RNText>
				</Pressable>
			) : null}
		</Pressable>
	)
}

/** Asks before a colour comes off the list, so a tap does not lose it. */
function RemoveColour({
	name,
	confirming,
	onAsk,
	onCancel,
	onRemove,
}: {
	name: string
	confirming: boolean
	onAsk: () => void
	onCancel: () => void
	onRemove: () => void
}) {
	if (confirming) {
		return (
			<View style={styles.confirmBar}>
				<Text variant="body-sm/medium" color="text-default">
					Remove the colour for {name}?
				</Text>
				<View style={styles.confirmButtons}>
					<Pressable
						onPress={onCancel}
						style={styles.confirmButton}
						accessibilityLabel="Keep the colour"
					>
						<Text variant="body-sm/semibold" color="text-default">
							Cancel
						</Text>
					</Pressable>
					<Pressable
						onPress={onRemove}
						style={[styles.confirmButton, styles.confirmRemove]}
						accessibilityLabel="Remove the colour"
					>
						<Text variant="body-sm/semibold" color="text-default">
							Remove
						</Text>
					</Pressable>
				</View>
			</View>
		)
	}
	return (
		<Pressable
			onPress={onAsk}
			style={styles.removeButton}
			accessibilityLabel="Remove the colour"
		>
			<Text variant="body-sm/semibold" color="text-muted">
				Remove colour
			</Text>
		</Pressable>
	)
}

/** The colour controls for one person, with a message of theirs on top. */
function PersonColour({
	settings,
	person,
	avatar,
	colour,
	hasColour,
	onChange,
	confirming,
	onAskRemove,
	onCancelRemove,
	onRemove,
	previewText,
	note,
	colourName,
}: {
	settings: Settings
	person: { id: string; name: string }
	/** Their picture, already resolved. */
	avatar?: string
	colour: string
	hasColour: boolean
	onChange: (hex: string) => void
	confirming: boolean
	onAskRemove: () => void
	onCancelRemove: () => void
	onRemove: () => void
	/** What the line under their name says. */
	previewText: string
	/** What the line under the controls says. */
	note: string
	/** Colours the name instead of the line under it. */
	colourName?: boolean
}) {
	const [rowWidth, setRowWidth] = useState(0)
	const [wheelOpen, setWheelOpen] = useState(false)
	const size = swatchSize(rowWidth, Dimensions.get('window').width)
	const hsl = hexToHsl(colour)
	const light = Math.round(hsl.light)
	const chosen = colour.toUpperCase()

	return (
		<>
			<View style={styles.preview}>
				<View style={styles.previewRow}>
					{avatar ? (
						<Image source={{ uri: avatar }} style={styles.avatarImage} />
					) : (
						<View style={[styles.avatar, { backgroundColor: '#5865F2' }]}>
							<RNText style={styles.avatarText}>
								{person.name.trim().charAt(0).toUpperCase() || '?'}
							</RNText>
						</View>
					)}
					<View style={styles.previewBody}>
						<View style={styles.previewName}>
							<RNText
								style={[styles.name, colourName ? { color: colour } : null]}
							>
								{person.name}
							</RNText>
							<RNText style={styles.time}>Today at 11:24 PM</RNText>
						</View>
						<RNText
							style={[
								styles.previewText,
								{ color: colourName ? '#dbdee1' : colour },
							]}
						>
							{previewText}
						</RNText>
					</View>
				</View>
			</View>

			<View style={styles.sheetGroup}>
				<Text variant="body-xs/semibold" color="text-muted">
					COLOUR
				</Text>
				<View
					style={styles.swatchRow}
					onLayout={event => setRowWidth(event.nativeEvent.layout.width)}
				>
					{QUICK.map(([hex, name]) => {
						const quick = hexToHsl(hex)
						const shown = hueHex(quick.hue, quick.sat, light)
						return (
							<Pressable
								key={hex}
								accessibilityLabel={name}
								onPress={() => onChange(shown)}
								style={[
									styles.swatch,
									{
										width: size,
										height: size,
										borderRadius: size / 2,
										backgroundColor: shown,
									},
									shown.toUpperCase() === chosen && styles.swatchOn,
								]}
							/>
						)
					})}
					<Pressable
						accessibilityLabel="All colours"
						onPress={() => setWheelOpen(open => !open)}
						style={[
							styles.wheelButton,
							{ width: size, height: size, borderRadius: size / 2 },
						]}
					>
						<Image
							source={{ uri: WHEEL_URI }}
							style={styles.wheelImage}
							resizeMode="cover"
						/>
					</Pressable>
				</View>
				<View style={styles.brightness}>
					<View style={styles.sliderHeader}>
						<Text variant="body-sm/semibold" color="text-default">
							Brightness
						</Text>
						<Text variant="body-sm/medium" color="text-muted">
							{String(light)}
						</Text>
					</View>
					<Slider
						value={light}
						step={1}
						minimumValue={0}
						maximumValue={100}
						minValue={0}
						maxValue={100}
						onValueChange={(value: number) =>
							onChange(hueHex(hsl.hue, hsl.sat, value))
						}
						onChange={(value: number) =>
							onChange(hueHex(hsl.hue, hsl.sat, value))
						}
						accessibilityLabel="Brightness"
					/>
				</View>
				<View style={styles.currentRow}>
					<Text variant="body-sm/medium" color="text-muted">
						Current colour
					</Text>
					<RNText style={styles.hexValue}>{chosen}</RNText>
					<View style={[styles.hexChip, { backgroundColor: chosen }]} />
				</View>
				{wheelOpen ? (
					<Wheel settings={settings} colour={colour} onChange={onChange} />
				) : null}
			</View>

			<Text variant="body-sm/medium" color="text-muted">
				{note}
			</Text>

			{hasColour ? (
				<RemoveColour
					name={person.name}
					confirming={confirming}
					onAsk={onAskRemove}
					onCancel={onCancelRemove}
					onRemove={onRemove}
				/>
			) : null}
		</>
	)
}

/** The sheet behind "Customise a colour for each person". */
function PeopleSheet({
	open,
	settings,
	onClose,
	target = 'text',
}: {
	open: boolean
	settings: Settings
	onClose: () => void
	/** Which colours the sheet edits: the message text ones, or the username ones. */
	target?: 'text' | 'username'
}) {
	const names = target === 'username'
	const list = names ? settings.usernames.people : settings.people
	const base = names ? settings.usernames.colour : settings.colour
	const save = (people: Person[]) =>
		names ? updateUsernames({ people }) : update({ people })
	const find = (id: string) => list.find(entry => entry.id === id)

	const [query, setQuery] = useState('')
	const [picked, setPicked] = useState<{
		id: string
		name: string
		avatar?: string
	} | null>(null)
	const [confirming, setConfirming] = useState<string | null>(null)

	const close = () => {
		setQuery('')
		setPicked(null)
		setConfirming(null)
		onClose()
	}

	const back = () => {
		setConfirming(null)
		setPicked(null)
	}

	const remove = (id: string) => {
		save(list.filter(entry => entry.id !== id))
		setConfirming(null)
		setPicked(null)
	}

	const person = picked ? find(picked.id) : undefined
	const colour = person?.colour ?? base

	const setColour = (hex: string) => {
		if (!picked) return
		const hsl = hexToHsl(hex)
		const entry: Person = {
			id: picked.id,
			name: picked.name,
			avatar: picked.avatar ?? person?.avatar,
			colour: hex.toUpperCase(),
			hue: hsl.hue,
			sat: hsl.sat,
		}
		save(withPerson(list, entry))
	}

	const search = query.trim().toLowerCase()
	const matches = search
		? knownUsers()
				.filter(user =>
					`${user.name} ${user.handle ?? ''}`.toLowerCase().includes(search),
				)
				.slice(0, 30)
		: []

	return (
		<Modal
			visible={open}
			transparent
			animationType="slide"
			statusBarTranslucent
			onRequestClose={close}
		>
			<View style={styles.backdrop}>
				<Pressable style={StyleSheet.absoluteFill} onPress={close} />
				<View style={styles.sheet}>
					<View style={styles.handle} />
					{picked ? (
						<>
							<View style={styles.sheetHead}>
								<Pressable onPress={back} accessibilityLabel="Back">
									<Text variant="body-md/medium" color="text-muted">
										Back
									</Text>
								</Pressable>
								<Text variant="body-lg/semibold" color="text-default">
									{picked.name}
								</Text>
								<Pressable onPress={close} accessibilityLabel="Done">
									<Text variant="body-md/medium" color="text-muted">
										Done
									</Text>
								</Pressable>
							</View>
							<ScrollView>
								<PersonColour
									settings={settings}
									person={picked}
									avatar={personAvatar(picked.id, picked.avatar)}
									colour={colour}
									hasColour={Boolean(person)}
									onChange={setColour}
									confirming={confirming === picked.id}
									onAskRemove={() => setConfirming(picked.id)}
									onCancelRemove={() => setConfirming(null)}
									onRemove={() => remove(picked.id)}
									colourName={names}
									previewText={
										names
											? 'This is how their name looks.'
											: 'This is how their messages look.'
									}
									note={
										names
											? `${picked.name}'s name keeps this colour, whatever the one colour says.`
											: `${picked.name} keeps this colour in DMs and servers, whatever Apply to and Chats say.`
									}
								/>
							</ScrollView>
						</>
					) : (
						<>
							<View style={styles.sheetHead}>
								<Text variant="body-lg/semibold" color="text-default">
									{names ? 'Username colours' : 'People colours'}
								</Text>
								<Pressable onPress={close} accessibilityLabel="Done">
									<Text variant="body-md/medium" color="text-muted">
										Done
									</Text>
								</Pressable>
							</View>
							<ScrollView>
								<TextInput
									value={query}
									onChangeText={setQuery}
									placeholder="Search by name"
									placeholderTextColor="#949ba4"
									autoCapitalize="none"
									autoCorrect={false}
									style={styles.search}
									accessibilityLabel="Search for a person"
								/>
								{list.length > 0 ? (
									<View style={styles.sheetGroup}>
										<Text variant="body-xs/semibold" color="text-muted">
											{names
												? 'WITH A NAME COLOUR'
												: 'WITH A COLOUR OF THEIR OWN'}
										</Text>
										<View style={styles.card}>
											{list.map(entry => (
												<PersonLine
													key={entry.id}
													user={{ id: entry.id, name: entry.name }}
													avatar={personAvatar(entry.id, entry.avatar)}
													colour={entry.colour}
													onPress={() =>
														setPicked({
															id: entry.id,
															name: entry.name,
															avatar: entry.avatar,
														})
													}
													onRemove={() =>
														setConfirming(
															confirming === entry.id ? null : entry.id,
														)
													}
												/>
											))}
										</View>
										{confirming &&
										list.some(entry => entry.id === confirming) ? (
											<RemoveColour
												name={find(confirming)?.name ?? 'this person'}
												confirming
												onAsk={() => setConfirming(confirming)}
												onCancel={() => setConfirming(null)}
												onRemove={() => remove(confirming)}
											/>
										) : null}
									</View>
								) : null}

								{search ? (
									matches.length > 0 ? (
										<View style={styles.sheetGroup}>
											<Text variant="body-xs/semibold" color="text-muted">
												PEOPLE
											</Text>
											<View style={styles.card}>
												{matches.map(user => (
													<PersonLine
														key={user.id}
														user={user}
														avatar={personAvatar(user.id, user.avatar)}
														colour={find(user.id)?.colour}
														onPress={() =>
															setPicked({
																id: user.id,
																name: user.name,
																avatar: user.avatar,
															})
														}
													/>
												))}
											</View>
										</View>
									) : (
										<Text variant="body-sm/medium" color="text-muted">
											No one by that name is on this phone yet. People appear
											here once you have a DM or a server in common open.
										</Text>
									)
								) : (
									<Text variant="body-sm/medium" color="text-muted">
										{names
											? 'Search for a person, tap them, then pick the colour their name takes. Their name keeps it in the chat list, the chat header and on their messages.'
											: 'Search for a person, tap them, then pick their colour. Their messages keep it in DMs and servers.'}
									</Text>
								)}
							</ScrollView>
						</>
					)}
				</View>
			</View>
		</Modal>
	)
}

/** A server Discord already knows about, for the blacklist search. */
interface KnownServer {
	id: string
	name: string
	icon?: string
	members?: number
}

/** Every server on this phone, by name. */
function knownServers(): KnownServer[] {
	try {
		const store = (
			Stores as unknown as {
				GuildStore?: { getGuilds?: () => Record<string, any> }
			}
		)?.GuildStore
		const all = store?.getGuilds?.() ?? {}
		const list: KnownServer[] = []
		for (const guild of Object.values(all)) {
			const id: string | undefined = guild?.id
			if (!id) continue
			const members = Number(guild?.memberCount ?? guild?.member_count)
			list.push({
				id,
				name:
					typeof guild?.name === 'string' && guild.name
						? guild.name
						: 'A server',
				icon:
					typeof guild?.icon === 'string' && guild.icon
						? guild.icon
						: undefined,
				members: Number.isFinite(members) && members > 0 ? members : undefined,
			})
		}
		list.sort((a, b) => a.name.localeCompare(b.name))
		return list
	} catch {
		return []
	}
}

/** The icon URL for a server id and icon hash, in the shape the client uses. */
function serverIconUrl(id: string, hash?: string): string | undefined {
	if (!id || !hash) return undefined
	return `${CDN}/icons/${id}/${hash}.png?size=96`
}

/** What the Blacklist row says it holds. */
function blacklistLabel(settings: Settings): string {
	const dms = settings.blockedDms.length
	const servers = settings.blockedServers.length
	if (dms === 0 && servers === 0) return 'None yet'
	const parts: string[] = []
	if (dms > 0) parts.push(dms === 1 ? '1 DM' : `${dms} DMs`)
	if (servers > 0) parts.push(servers === 1 ? '1 server' : `${servers} servers`)
	return `${parts.join(' and ')} keep Discord's own colour`
}

/** One DM on the blacklist, or one in the search results waiting to be added. */
function BlockedPersonLine({
	name,
	handle,
	avatar,
	onAdd,
	onRemove,
}: {
	name: string
	handle?: string
	avatar?: string
	onAdd?: () => void
	onRemove?: () => void
}) {
	return (
		<View style={styles.personRow}>
			{avatar ? (
				<Image source={{ uri: avatar }} style={styles.personAvatar} />
			) : (
				<View style={[styles.personAvatar, styles.personInitial]}>
					<RNText style={styles.personInitialText}>
						{name.trim().charAt(0).toUpperCase() || '?'}
					</RNText>
				</View>
			)}
			<View style={styles.personText}>
				<Text variant="body-md/medium" color="text-default">
					{name}
				</Text>
				{handle ? (
					<Text variant="body-sm/medium" color="text-muted">
						{handle}
					</Text>
				) : null}
			</View>
			{onAdd ? (
				<Pressable
					onPress={onAdd}
					style={styles.personAdd}
					accessibilityLabel={`Leave ${name} out`}
					hitSlop={10}
				>
					<RNText style={styles.personAddText}>+</RNText>
				</Pressable>
			) : null}
			{onRemove ? (
				<Pressable
					onPress={onRemove}
					style={styles.personRemove}
					accessibilityLabel={`Take ${name} off the blacklist`}
					hitSlop={10}
				>
					<RNText style={styles.personRemoveText}>✕</RNText>
				</Pressable>
			) : null}
		</View>
	)
}

/** One server on the blacklist, or one in the search results. */
function BlockedServerLine({
	name,
	members,
	icon,
	onAdd,
	onRemove,
}: {
	name: string
	members?: number
	icon?: string
	onAdd?: () => void
	onRemove?: () => void
}) {
	return (
		<View style={styles.personRow}>
			{icon ? (
				<Image source={{ uri: icon }} style={styles.serverAvatar} />
			) : (
				<View style={[styles.serverAvatar, styles.personInitial]}>
					<RNText style={styles.personInitialText}>
						{name.trim().charAt(0).toUpperCase() || '?'}
					</RNText>
				</View>
			)}
			<View style={styles.personText}>
				<Text variant="body-md/medium" color="text-default">
					{name}
				</Text>
				{members ? (
					<Text variant="body-sm/medium" color="text-muted">
						{members === 1 ? '1 member' : `${members} members`}
					</Text>
				) : null}
			</View>
			{onAdd ? (
				<Pressable
					onPress={onAdd}
					style={styles.personAdd}
					accessibilityLabel={`Leave ${name} out`}
					hitSlop={10}
				>
					<RNText style={styles.personAddText}>+</RNText>
				</Pressable>
			) : null}
			{onRemove ? (
				<Pressable
					onPress={onRemove}
					style={styles.personRemove}
					accessibilityLabel={`Take ${name} off the blacklist`}
					hitSlop={10}
				>
					<RNText style={styles.personRemoveText}>✕</RNText>
				</Pressable>
			) : null}
		</View>
	)
}

/**
 * The chats left out of the colours: the DMs and servers already on the list,
 * and a search over both to add one. Nothing here is recoloured.
 */
function BlacklistPage({
	settings,
	onBack,
}: {
	settings: Settings
	onBack: () => void
}) {
	const [query, setQuery] = useState('')
	const search = query.trim().toLowerCase()
	const backIcon = iconName([
		'ChevronLeftIcon',
		'ArrowLeftIcon',
		'ChevronSmallLeftIcon',
	])

	const addDm = (user: KnownUser) =>
		update({
			blockedDms: withBlockedDm(settings.blockedDms, {
				id: user.id,
				name: user.name,
				avatar: user.avatar,
			}),
		})

	const addServer = (server: KnownServer) =>
		update({
			blockedServers: withBlockedServer(settings.blockedServers, {
				id: server.id,
				name: server.name,
				icon: server.icon,
			}),
		})

	const people = search
		? knownUsers()
				.filter(user =>
					`${user.name} ${user.handle ?? ''}`.toLowerCase().includes(search),
				)
				.filter(user => !settings.blockedDms.some(dm => dm.id === user.id))
				.slice(0, 30)
		: []
	const servers = search
		? knownServers()
				.filter(server => server.name.toLowerCase().includes(search))
				.filter(
					server =>
						!settings.blockedServers.some(item => item.id === server.id),
				)
				.slice(0, 30)
		: []
	const empty =
		settings.blockedDms.length === 0 && settings.blockedServers.length === 0

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<TableRowGroup>
						<TableRow
							icon={
								backIcon ? <TableRowAssetIcon name={backIcon} /> : undefined
							}
							label="Back"
							onPress={onBack}
						/>
					</TableRowGroup>

					<View style={styles.note}>
						<Text variant="body-sm/medium" color="text-muted">
							Nothing on this list is recoloured. Their messages and names stay
							exactly as Discord draws them, whatever the colours above say.
						</Text>
					</View>

					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search a DM or a server"
						placeholderTextColor="#949ba4"
						autoCapitalize="none"
						autoCorrect={false}
						style={styles.search}
						accessibilityLabel="Search a DM or a server"
					/>

					{settings.blockedDms.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								{`DMS · ${settings.blockedDms.length}`}
							</Text>
							<View style={styles.card}>
								{settings.blockedDms.map(dm => (
									<BlockedPersonLine
										key={dm.id}
										name={dm.name}
										avatar={personAvatar(dm.id, dm.avatar)}
										onRemove={() =>
											update({
												blockedDms: settings.blockedDms.filter(
													item => item.id !== dm.id,
												),
											})
										}
									/>
								))}
							</View>
						</View>
					) : null}

					{settings.blockedServers.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								{`SERVERS · ${settings.blockedServers.length}`}
							</Text>
							<View style={styles.card}>
								{settings.blockedServers.map(server => (
									<BlockedServerLine
										key={server.id}
										name={server.name}
										icon={serverIconUrl(server.id, server.icon)}
										onRemove={() =>
											update({
												blockedServers: settings.blockedServers.filter(
													item => item.id !== server.id,
												),
											})
										}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && people.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								PEOPLE
							</Text>
							<View style={styles.card}>
								{people.map(user => (
									<BlockedPersonLine
										key={user.id}
										name={user.name}
										handle={user.handle}
										avatar={personAvatar(user.id, user.avatar)}
										onAdd={() => addDm(user)}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && servers.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								SERVERS
							</Text>
							<View style={styles.card}>
								{servers.map(server => (
									<BlockedServerLine
										key={server.id}
										name={server.name}
										members={server.members}
										icon={serverIconUrl(server.id, server.icon)}
										onAdd={() => addServer(server)}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && people.length === 0 && servers.length === 0 ? (
						<Text variant="body-sm/medium" color="text-muted">
							No DM or server by that name is on this phone yet. A DM shows up
							here once you have a chat with them, and a server once it is in
							your server list.
						</Text>
					) : null}

					{!search && empty ? (
						<Text variant="body-sm/medium" color="text-muted">
							Search for a DM or a server above, then tap + to leave it out.
						</Text>
					) : null}
				</View>
			</ScrollView>
		</Page>
	)
}

function Choice({
	title,
	options,
	value,
	onPick,
}: {
	title: string
	options: Array<[string, string, string]>
	value: string
	onPick: (value: string) => void
}) {
	return (
		<View style={styles.group}>
			<Text variant="body-xs/semibold" color="text-muted">
				{title}
			</Text>
			<View style={styles.card}>
				{options.map(([key, label, sub]) => (
					<Pressable
						key={key}
						onPress={() => onPick(key)}
						style={styles.choiceRow}
					>
						<View style={styles.choiceText}>
							<Text variant="body-md/medium" color="text-default">
								{label}
							</Text>
							<Text variant="body-sm/medium" color="text-muted">
								{sub}
							</Text>
						</View>
						<View style={[styles.radio, value === key && styles.radioOn]}>
							{value === key ? <View style={styles.radioDot} /> : null}
						</View>
					</Pressable>
				))}
			</View>
		</View>
	)
}

const styles: Record<string, any> = {
	page: { gap: 20, paddingBottom: 24 },
	group: { gap: 8 },
	errorTitle: { color: '#f2f3f5', fontSize: 16, fontWeight: '700' },
	errorText: { color: '#949ba4', fontSize: 13, marginTop: 6 },
	preview: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
	},
	previewRow: { flexDirection: 'row', gap: 10 },
	previewBody: { flex: 1 },
	previewName: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: 6,
		flexWrap: 'wrap',
	},
	avatar: {
		width: 38,
		height: 38,
		borderRadius: 19,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarImage: { width: 38, height: 38, borderRadius: 19 },
	avatarText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
	name: { color: '#f2f3f5', fontSize: 14.5, fontWeight: '700' },
	time: { fontSize: 11, color: '#949ba4' },
	previewText: { fontSize: 15, lineHeight: 21, marginTop: 2 },
	pills: { flexDirection: 'row', gap: 4 },
	pill: {
		flex: 1,
		paddingVertical: 10,
		borderRadius: 9,
		alignItems: 'center',
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
	},
	pillOn: { backgroundColor: 'rgba(255, 255, 255, 0.14)' },
	swatchRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	swatchOn: { borderColor: 'rgba(255, 255, 255, 0.95)' },
	wheelButton: { overflow: 'hidden', borderWidth: 2, borderColor: '#ffffff' },
	wheelImage: { width: '100%', height: '100%' },
	wheelBig: {
		alignSelf: 'center',
		marginTop: 6,
		overflow: 'hidden',
	},
	wheelBigImage: { width: '100%', height: '100%' },
	wheelWash: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
	marker: {
		position: 'absolute',
		left: 0,
		top: 0,
		width: 22,
		height: 22,
		borderRadius: 11,
		borderWidth: 3,
		borderColor: '#ffffff',
	},
	brightness: { marginTop: 10, gap: 8 },
	codeButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.06)',
	},
	codeHint: { color: '#949ba4', fontSize: 13, flexShrink: 1 },
	codeField: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 12,
	},
	codeInput: {
		flex: 1,
		color: '#f2f3f5',
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 15,
	},
	codeApply: {
		paddingHorizontal: 16,
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.14)',
	},
	currentRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 14,
		backgroundColor: 'rgba(255, 255, 255, 0.06)',
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	hexRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
	hexValue: { flex: 1, flexShrink: 1, color: '#dbdee1', fontSize: 14 },
	hexChip: { width: 34, height: 34, borderRadius: 9 },
	card: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
		gap: 10,
	},
	sliderHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	choiceRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingVertical: 10,
	},
	choiceText: { flex: 1, gap: 2 },
	switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
	radio: {
		width: 20,
		height: 20,
		borderRadius: 10,
		borderWidth: 2,
		borderColor: '#b5bac1',
		alignItems: 'center',
		justifyContent: 'center',
	},
	radioOn: { borderColor: '#5865f2' },
	radioDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
		backgroundColor: '#5865f2',
	},
	note: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
	},
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.65)',
		justifyContent: 'flex-end',
	},
	sheet: {
		backgroundColor: '#2b2d31',
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 16,
		paddingTop: 10,
		paddingBottom: 22,
		maxHeight: '80%',
	},
	handle: {
		alignSelf: 'center',
		width: 42,
		height: 4,
		borderRadius: 2,
		backgroundColor: '#5c5f66',
		marginBottom: 12,
	},
	sheetHead: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 12,
	},
	search: {
		color: '#f2f3f5',
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 15,
		marginBottom: 14,
	},
	sheetGroup: { gap: 8, marginBottom: 16 },
	personRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingVertical: 7,
	},
	personAvatar: { width: 34, height: 34, borderRadius: 17 },
	personInitial: {
		backgroundColor: '#5865F2',
		alignItems: 'center',
		justifyContent: 'center',
	},
	personInitialText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
	personText: { flex: 1, gap: 1 },
	personDot: {
		width: 26,
		height: 26,
		borderRadius: 13,
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.9)',
	},
	personRemove: { paddingHorizontal: 6, paddingVertical: 2 },
	personAdd: {
		width: 28,
		height: 28,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(88, 101, 242, 0.22)',
	},
	personAddText: { color: '#a9b2ff', fontSize: 17, fontWeight: '700' },
	serverAvatar: { width: 34, height: 34, borderRadius: 11 },
	personRemoveText: { color: '#949ba4', fontSize: 14, fontWeight: '700' },
	removeButton: {
		alignSelf: 'flex-start',
		marginTop: 14,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.06)',
	},
	confirmBar: {
		marginTop: 10,
		padding: 14,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.06)',
		gap: 10,
	},
	confirmButtons: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
	confirmButton: {
		paddingHorizontal: 14,
		paddingVertical: 9,
		borderRadius: 10,
		backgroundColor: 'rgba(255, 255, 255, 0.1)',
	},
	confirmRemove: { backgroundColor: 'rgba(237, 66, 69, 0.9)' },
}
