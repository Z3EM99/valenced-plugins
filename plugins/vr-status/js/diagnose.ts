/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * What Discord itself says about this account's sessions.
 *
 * The badge is a per-session client status, so the question "is it there" is a
 * question about the session list, not about anything this plugin stores. These
 * two lines are read from the app's own stores and printed into the log, so a
 * phone that shows no badge says whether Discord has the VR session at all.
 */
import { describe } from './api'
import { flux } from './runtime'

function stores(): any {
	try {
		return flux()?.Stores ?? null
	} catch {
		return null
	}
}

/** One line: every session this client knows about, and the platform each claims. */
export function sessionLine(): string {
	const all = stores()
	if (!all) return 'sessions: this client does not expose its stores'

	let sessions: any = null
	try {
		sessions = all.SessionsStore?.getSessions?.()
	} catch (error) {
		return `sessions: could not be read, ${describe(error)}`
	}

	if (!sessions || typeof sessions !== 'object') {
		return 'sessions: this client does not expose its session list'
	}

	const parts: string[] = []
	for (const id of Object.keys(sessions)) {
		const session = sessions[id]
		const client = session?.clientInfo?.client ?? 'unknown'
		const status = session?.status ?? '?'
		parts.push(`${String(id).startsWith('h:') ? 'headless' : client}:${status}`)
	}

	return `sessions: ${parts.length > 0 ? parts.join(', ') : 'none'}`
}

/** One line: the platforms the app holds for this account's own presence. */
export function presenceLine(): string {
	const all = stores()
	if (!all) return 'own presence: this client does not expose its stores'

	try {
		const me = all.UserStore?.getCurrentUser?.()
		const id = me?.id
		if (!id) return 'own presence: not signed in yet'

		const status = all.PresenceStore?.getClientStatus?.(id)
		if (!status || typeof status !== 'object') return 'own presence: not held by this client'

		const platforms = Object.keys(status)
		return `own presence: ${platforms.length > 0 ? platforms.join(', ') : 'none'}`
	} catch (error) {
		return `own presence: could not be read, ${describe(error)}`
	}
}
