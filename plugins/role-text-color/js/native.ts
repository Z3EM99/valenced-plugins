/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The native half, and the only place its method names live.
 */
import { callNativeMethodSync } from '@valenced/modules/native'
import { log } from './log'

/** Sends the whole message-to-stops map, as one JSON string. */
export const SET_ROLES = 'com.z3em99.role-text-color.setRoles'

/** Takes the map back when the plugin stops. */
export const CLEAR_ROLES = 'com.z3em99.role-text-color.clear'

/** The jar's own status line. */
export const STATUS = 'com.z3em99.role-text-color.status'

/** A value as one short line, whatever the jar returns. */
export function describe(value: unknown): string {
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
export function callNative(method: string, args: unknown[]): { ok: boolean; value: unknown } {
	try {
		return { ok: true, value: callNativeMethodSync(method, args) }
	} catch (error) {
		return { ok: false, value: (error as { message?: string })?.message ?? String(error) }
	}
}

/** Writes the jar's status line, saying which moment it is. */
export function logJarStatus(where: string): void {
	const result = callNative(STATUS, [])
	log(
		result.ok
			? `jar status ${where}: ${describe(result.value)}`
			: `jar status ${where}: the call failed: ${describe(result.value)}`,
	)
}
