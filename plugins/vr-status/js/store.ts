/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * What has to survive a restart: the token pair, and the PKCE pair between the
 * moment the browser opens and the moment the link comes back. Both live in the
 * plugin's own JSON storage, never in a log and never on screen.
 */
export interface Settings {
	/** The OAuth token that carries activities.write. */
	accessToken: string
	refreshToken: string
	expiresAt: number
	scope: string
	/** The session's own token, while it is alive. */
	sessionToken: string
	/** The pending login: verifier, state, and when the page was opened. */
	verifier: string
	state: string
	pendingAt: number
	/** True after Stop, so a restart does not quietly put the badge back. */
	paused: boolean
}

export const DEFAULTS: Settings = {
	accessToken: '',
	refreshToken: '',
	expiresAt: 0,
	scope: '',
	sessionToken: '',
	verifier: '',
	state: '',
	pendingAt: 0,
	paused: false,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	const merged: any = { ...DEFAULTS }
	for (const key of Object.keys(DEFAULTS) as Array<keyof Settings>) {
		const value = saved[key]
		if (value !== undefined && value !== null) merged[key] = value
	}
	return merged as Settings
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}
