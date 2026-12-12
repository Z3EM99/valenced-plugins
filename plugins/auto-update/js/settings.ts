/** What the plugin remembers between runs. */

export interface ReloadRecord {
	id: string
	name: string
	version: string
	/** Epoch milliseconds. */
	at: number
}

export interface Settings {
	/** Master switch: install newer versions on its own. */
	enabled: boolean
	/** Reload Discord once an update lands. Off installs and leaves the reload to him. */
	autoReload: boolean
	/** AM/PM on the Last reload row when true, 24-hour clock when false. */
	hour12: boolean
	/** Plugin IDs that never update on their own. */
	blacklist: string[]
	/** IDs this plugin paused itself, so a hold he set by hand is never released. */
	held: string[]
	/** Epoch milliseconds of the last check that finished. */
	lastCheck: number | null
	lastReload: ReloadRecord | null
	/** `<id>@<version>` sets already reloaded for, newest last. */
	reloaded: string[]
	/** The last error, kept so Copy log can show it. */
	lastError?: string
}

export const VERSION = '1.0.1'

export const DefaultSettings: Settings = {
	enabled: true,
	autoReload: true,
	hour12: false,
	blacklist: [],
	held: [],
	lastCheck: null,
	lastReload: null,
	reloaded: [],
}
