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
	/** Leave the panel open after a reply. */
	stayOpen: boolean
}

export const DEFAULTS: Settings = {
	bubble: true,
	sizeDp: 56,
	messages: 12,
	badge: true,
	opacity: 100,
	onlyUnread: false,
	hideUntilMessage: true,
	stayOpen: true,
}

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
