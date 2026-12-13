/**
 * The plugin's one setting, plus the storage handle the sheet reads it from.
 * The sheet can be opened from a profile, where no api object is handed down,
 * so the handle is kept here once start() has it.
 */

export interface Settings {
	clearUnowned: boolean
}

export const DefaultSettings: Settings = { clearUnowned: false }

export const state: {
	storage?: {
		cache?: Partial<Settings>
		set?: (value: Settings, replace?: boolean) => unknown
	}
} = {}

export function settings(): Settings {
	return { ...DefaultSettings, ...(state.storage?.cache ?? {}) }
}

export function clearUnowned(): boolean {
	return settings().clearUnowned
}

export function save(next: Partial<Settings>) {
	try {
		void state.storage?.set?.({ ...settings(), ...next }, true)
	} catch {
		// A setting that cannot be saved still applies to this run.
	}
}
