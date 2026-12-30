/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The native half, and the only place its method names live.
 *
 * The jar registers the names it registers; the jar agent names them, so each is one
 * line here to change and nothing else in the plugin knows them. A call that fails is
 * written into the log instead of thrown, because a probe that stops on a missing jar
 * answers nothing.
 */

import { callNativeMethodSync } from './runtime.ts'
import { log } from './log.ts'

/** Sends the whole author-to-stops map, as one JSON string. */
export const SET_STOPS = 'com.z3em99.role-probe.setStops'

/** Takes the map back when the plugin stops. */
export const CLEAR_STOPS = 'com.z3em99.role-probe.clearStops'

/** The jar's own status line. */
export const STATUS = 'com.z3em99.role-probe.status'

/** A value as one short line, whatever the jar returns. */
export function describe(value: any): string {
	if (value === undefined) return 'nothing'
	if (value === null) return 'null'
	if (typeof value === 'object') {
		try {
			const text = JSON.stringify(value)
			if (typeof text === 'string') {
				return text.length > 180 ? `${text.slice(0, 180)}...` : text
			}
		} catch {
			return 'unreadable'
		}
		return 'unreadable'
	}
	return String(value)
}

/** One native call, with its failure kept as a value. */
export function callNative(method: string, args: any[]): { ok: boolean; value: any } {
	try {
		return { ok: true, value: callNativeMethodSync(method, args) }
	} catch (error) {
		return { ok: false, value: (error as any)?.message ?? String(error) }
	}
}

/** Writes the jar's status line, saying which moment it is. */
export function logJarStatus(where: string): void {
	const result = callNative(STATUS, [])
	log(
		result.ok
			? `role probe: jar status ${where}: ${describe(result.value)}`
			: `role probe: jar status ${where}: the call failed: ${describe(result.value)}`,
	)
}
