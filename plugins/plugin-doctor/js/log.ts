/*
 * Part of Plugin Doctor, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * What the doctor has caught, kept as text so it can be copied out, and kept in
 * the plugin's own storage so it survives the reload that follows a plugin
 * failing.
 */
export interface Entry {
	at: number
	/** The plugin that failed. */
	id: string
	name?: string
	/** Where it failed: loading its script, starting it, or after the fact. */
	phase: string
	message: string
	stack?: string
}

export interface DoctorState {
	entries: Entry[]
	/** What the doctor could hook on this build, so an empty log can be read. */
	hooks: string
}

export const DEFAULTS: DoctorState = { entries: [], hooks: 'not started yet' }

const MAX = 40

export function describe(error: unknown): { message: string; stack?: string } {
	if (error === null || error === undefined) return { message: String(error) }
	if (error instanceof Error) {
		return { message: `${error.name}: ${error.message}`, stack: error.stack }
	}
	if (typeof error === 'object') {
		const any = error as Record<string, unknown>
		const message = typeof any.message === 'string' ? any.message : JSON.stringify(any)
		const stack = typeof any.stack === 'string' ? any.stack : undefined
		const name = typeof any.name === 'string' ? any.name : 'Error'
		return { message: `${name}: ${message}`, stack }
	}
	return { message: String(error) }
}

export function stamp(at: number): string {
	const date = new Date(at)
	const pad = (value: number) => String(value).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function logText(state: DoctorState): string {
	const lines = ['Plugin Doctor log', `hooks: ${state.hooks}`, `entries: ${state.entries.length}`]
	if (state.entries.length === 0) {
		lines.push('', 'Nothing has failed since the doctor started.')
		return lines.join('\n')
	}
	state.entries.forEach((entry, index) => {
		lines.push('')
		lines.push(`[${index + 1}] ${stamp(entry.at)} · ${entry.id}${entry.name ? ` (${entry.name})` : ''} · ${entry.phase}`)
		lines.push(entry.message)
		if (entry.stack) lines.push(entry.stack)
	})
	return lines.join('\n')
}

export function append(state: DoctorState, entry: Entry): DoctorState {
	const same = state.entries.some(
		old => old.id === entry.id && old.phase === entry.phase && old.message === entry.message,
	)
	if (same) return state
	const entries = [...state.entries, entry]
	if (entries.length > MAX) entries.splice(0, entries.length - MAX)
	return { ...state, entries }
}
