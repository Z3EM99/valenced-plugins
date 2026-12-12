/** What the plugin remembers between runs. */
import type { SortMode } from './sort'

export type ThemeName = 'light' | 'ash' | 'dark' | 'onyx'

export interface Settings {
	/** AM/PM when true, 24-hour clock when false. */
	hour12: boolean
	showYear: boolean
	showMonth: boolean
	monthAsNumber: boolean
	sortOrder: SortMode
	showDay: boolean
	showHour: boolean
	showMinute: boolean
	/** Which palette every page of this plugin draws in. */
	theme: ThemeName
	/** Release time of a published version, keyed `<id>@<version>`. Never changes, so never expires. */
	dates?: Record<string, string>
	liveVersionDates?: Record<string, string>
	/** The last error the plugin hit, kept so it can be copied in one tap. */
	lastError?: string
	lastErrorAt?: string
}

export const VERSION = '1.0.10'
export const OWN_RELEASE_STAMP = '2026-12-12T21:04:07Z'

export const DefaultSettings: Settings = {
	hour12: false,
	showYear: true,
	showMonth: true,
	monthAsNumber: false,
	sortOrder: 'name',
	showDay: true,
	showHour: true,
	showMinute: true,
	theme: 'dark',
}
