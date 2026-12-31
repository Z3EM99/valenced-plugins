import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	/** The bubble on screen. */
	bubble: boolean
	/** How big the bubble is, in dp. */
	sizeDp: number
	/** How many messages the panel shows. */
	messages: number
	/** The unread count on the bubble. */
	badge: boolean
	/** How solid the bubble's own skin is, 0 to 100. */
	opacity: number
	/** Show the bubble only while there are unread messages. */
	onlyUnread: boolean
	/** The panel's Hide bubble only hides it until the next message, instead of switching it off. */
	hideUntilMessage: boolean
	/** Hide the bubble while Discord itself is in front. Off by default: the bubble stays up. */
	autoHideInDiscord: boolean
	/** Where the colour wheel's brightness slider was left, by row label. */
	wheelDarkness?: Record<string, number>
	/** The ring drawn around the bubble. */
	ringOn: boolean
	ringColor: string
	ringOpacity: number
	/** Leave the panel open after a reply. */
	stayOpen: boolean
	/**
	 * Send a picked emoji or sticker as the real thing (`sticker_ids` and emoji markup) instead of a
	 * link. Real sends need the account to be allowed to use that expression; the link always works,
	 * which is why it is the default and why a failed real send falls back to it.
	 */
	sendReal: boolean
	/** The panel designer. */
	theme: string
	panelBg: string
	panelBorder: string
	panelText: string
	panelName: string
	panelMine: string
	panelOther: string
	panelRadius: number
	panelWidth: number
	panelHeight: number
	msgSize: number
	nameSize: number
	/** How big a sticker tile is in the picker, in dp. Its own number, apart from the emojis. */
	stickerSize: number
	/** How big an emoji tile is in the picker, in dp. */
	emojiSize: number
	gap: number
	sendColor: string
	sendText: string
	fieldColor: string
	fieldText: string
	showHeader: boolean
	showAvatar: boolean
	showClose: boolean
	showHide: boolean
	panelNameMine: string
	panelNameOther: string
	rememberPanel: boolean
	avatarBeside: boolean
	bgImage: string
	bgBlur: number
	bgDim: number
	glass: boolean
}

export const DEFAULTS: Settings = {
	bubble: true,
	sizeDp: 56,
	messages: 100,
	badge: true,
	opacity: 100,
	onlyUnread: false,
	hideUntilMessage: true,
	autoHideInDiscord: false,
	ringOn: true,
	ringColor: '#ffffff',
	ringOpacity: 100,
	stayOpen: true,
	theme: 'glass',
	panelBg: '#101114',
	panelBorder: '#ffffff',
	panelText: '#e3e5e8',
	panelName: '#ffffff',
	panelMine: '#b5c4ff',
	panelOther: '#e3e5e8',
	panelRadius: 22,
	panelWidth: 320,
	panelHeight: 380,
	msgSize: 13,
	nameSize: 11,
	stickerSize: 34,
	emojiSize: 34,
	gap: 6,
	sendColor: '#5865f2',
	sendText: '#ffffff',
	fieldColor: '#ffffff',
	// The box is white by default, so its text has to be dark: it used to be the panel's own light
	// colour, which is white on white.
	fieldText: '#111318',
	showHeader: true,
	showAvatar: true,
	showClose: true,
	showHide: true,
	panelNameMine: '#ffffff',
	panelNameOther: '#ffffff',
	rememberPanel: false,
	avatarBeside: false,
	bgImage: '',
	bgBlur: 0,
	bgDim: 40,
	glass: true,
}

/**
 * The theme presets. Picking one fills the individual colours, so Custom simply means the user
 * changed one of them afterwards.
 */
export const THEMES: { id: string; label: string; colours: Partial<Settings> }[] = [
	{
		id: 'light',
		label: 'Light',
		colours: {
			panelBg: '#f7f8fa',
			panelBorder: '#c9ccd4',
			panelText: '#2b2d31',
			panelName: '#111214',
			panelMine: '#2b52c8',
			panelOther: '#3a3d44',
			fieldColor: '#e6e8ee',
			fieldText: '#111318',
			sendColor: '#5865f2',
	sendText: '#ffffff',
			glass: false,
		},
	},
	{
		id: 'ash',
		label: 'Ash',
		colours: {
			panelBg: '#2b2d31',
			panelBorder: '#4b4d55',
			panelText: '#e3e5e8',
			panelName: '#ffffff',
			panelMine: '#b5c4ff',
			panelOther: '#dbdde1',
			fieldColor: '#3a3c42',
			fieldText: '#e9eaee',
			sendColor: '#5865f2',
	sendText: '#ffffff',
			glass: false,
		},
	},
	{
		id: 'dark',
		label: 'Dark',
		colours: {
			panelBg: '#1a1b1e',
			panelBorder: '#3a3c42',
			panelText: '#e3e5e8',
			panelName: '#ffffff',
			panelMine: '#b5c4ff',
			panelOther: '#d6d8dc',
			fieldColor: '#26282d',
			fieldText: '#e9eaee',
			sendColor: '#5865f2',
	sendText: '#ffffff',
			glass: false,
		},
	},
	{
		id: 'onyx',
		label: 'Onyx',
		colours: {
			panelBg: '#000000',
			panelBorder: '#2a2b30',
			panelText: '#e8e9ec',
			panelName: '#ffffff',
			panelMine: '#9fb3ff',
			panelOther: '#cfd1d6',
			fieldColor: '#141518',
			fieldText: '#e9eaee',
			sendColor: '#4752c4',
			glass: false,
		},
	},
	{
		id: 'glass',
		label: 'Glass',
		colours: {
			panelBg: '#101114',
			panelBorder: '#ffffff',
			panelText: '#e3e5e8',
			panelName: '#ffffff',
			panelMine: '#b5c4ff',
			panelOther: '#e3e5e8',
			fieldColor: '#ffffff',
			fieldText: '#111318',
			sendColor: '#5865f2',
	sendText: '#ffffff',
			glass: true,
		},
	},
]

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	const cache = storage?.cache as Partial<Settings> | undefined
	return { ...DEFAULTS, ...cache }
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
