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
	/** The plugin that failed, when one is known. */
	id: string
	name?: string
	/** Where it came from: loading its script, starting, a console print, a global error. */
	phase: string
	message: string
	stack?: string
	/** Anything the source had that does not fit the fields above, as JSON. */
	detail?: string
}

export interface DoctorState {
	entries: Entry[]
	/** What the doctor could hook on this build, so an empty log can be read. */
	hooks: string
}

export const DEFAULTS: DoctorState = { entries: [], hooks: 'not started yet' }

const MAX = 80

export function describe(error: unknown): { message: string; stack?: string } {
	if (error === null || error === undefined) return { message: String(error) }
	if (error instanceof Error) {
		const syntax = error.name === 'SyntaxError' ? 'SyntaxError (the script could not be parsed): ' : ''
		return { message: `${syntax}${error.name}: ${error.message}`, stack: error.stack }
	}
	if (typeof error === 'object') {
		try {
			const any = error as Record<string, unknown>
			const message = typeof any.message === 'string' ? any.message : JSON.stringify(any)
			const stack = typeof any.stack === 'string' ? any.stack : undefined
			const name = typeof any.name === 'string' ? any.name : 'Error'
			return { message: `${name}: ${message}`, stack }
		} catch {
			return { message: Object.prototype.toString.call(error) }
		}
	}
	return { message: String(error) }
}

/** Any value as JSON, with circles cut and depth kept small, for a plugin record. */
export function safeJson(value: unknown, limit = 4000): string {
	const seen = new WeakSet<object>()
	const walk = (input: any, depth: number): any => {
		try {
			if (input === null || input === undefined) return input
			const type = typeof input
			if (type === 'function') return `[function ${input.name || 'anonymous'}]`
			if (type !== 'object') return type === 'string' ? input.slice(0, 300) : input
			if (depth > 4) return '[…]'
			if (seen.has(input)) return '[circular]'
			seen.add(input)
			if (Array.isArray(input)) return input.slice(0, 20).map(item => walk(item, depth + 1))
			if (input instanceof Map) {
				return { map: [...input.entries()].slice(0, 20).map(([key, item]) => [String(key), walk(item, depth + 1)]) }
			}
			if (input instanceof Set) return { set: [...input.values()].slice(0, 20).map(item => walk(item, depth + 1)) }
			const out: Record<string, any> = {}
			let keys: string[] = []
			try {
				keys = Object.keys(input)
			} catch {
				return '[unreadable object]'
			}
			for (const key of keys.slice(0, 40)) {
				try {
					out[key] = walk(input[key], depth + 1)
				} catch {
					out[key] = '[unreadable]'
				}
			}
			return out
		} catch {
			return '[unreadable]'
		}
	}
	try {
		return JSON.stringify(walk(value, 0), null, 1).slice(0, limit)
	} catch {
		try {
			return String(value).slice(0, limit)
		} catch {
			return '[unprintable]'
		}
	}
}

export function stamp(at: number): string {
	const date = new Date(at)
	const pad = (value: number) => String(value).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function logText(state: DoctorState): string {
	const lines = ['Plugin Doctor log', `hooks: ${state.hooks}`, `entries: ${state.entries.length}`]
	if (state.entries.length === 0) {
		lines.push('', 'Nothing has been recorded since the doctor started.')
		return lines.join('\n')
	}
	state.entries.forEach((entry, index) => {
		lines.push('')
		lines.push(`[${index + 1}] ${stamp(entry.at)} · ${entry.id}${entry.name ? ` (${entry.name})` : ''} · ${entry.phase}`)
		lines.push(entry.message)
		if (entry.detail) lines.push(entry.detail)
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
