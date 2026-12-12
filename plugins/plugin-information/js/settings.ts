/** What the plugin remembers between runs. */

export type ThemeName = 'light' | 'ash' | 'dark' | 'onyx'

export interface Settings {
	/** 24-hour clock when true, AM/PM when false. */
	hour12: boolean
	showYear: boolean
	showMonth: boolean
	showDay: boolean
	showHour: boolean
	showMinute: boolean
	/** Which palette every page of this plugin draws in. */
	theme: ThemeName
	/** Release time of a published version, keyed `<id>@<version>`. Never changes, so never expires. */
	dates?: Record<string, string>
	/** Artifact URL of a published version, keyed the same way. */
	artifacts?: Record<string, string>
	/** The last error the plugin hit, kept so it can be copied in one tap. */
	lastError?: string
	lastErrorAt?: string
}

export const VERSION = '1.0.0'

export const DefaultSettings: Settings = {
	hour12: false,
	showYear: true,
	showMonth: true,
	showDay: true,
	showHour: true,
	showMinute: true,
	theme: 'dark',
}
