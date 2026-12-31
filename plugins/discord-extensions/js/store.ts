/**
 * The one switch this plugin keeps: whether its row sits in Settings.
 * Nothing is read from storage until a screen asks for it.
 */
export interface Settings {
	/** Show the Extensions row in Discord's Settings. */
	enabled: boolean
}

export const DEFAULTS: Settings = {
	enabled: true,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	try {
		const saved = (storage?.cache ?? {}) as Partial<Settings>
		return { enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULTS.enabled }
	} catch {
		return { ...DEFAULTS }
	}
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	try {
		storage?.use?.()
	} catch {
		// A screen still draws with the defaults.
	}
	return settings()
}

export function update(patch: Partial<Settings>): void {
	try {
		void storage?.set?.({ ...settings(), ...patch }, true)
	} catch {
		// The switch simply does not move.
	}
}
