/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */

/** What a client module hands back for itself, when the loader can be asked. */
const LIVE = Symbol.for('valenced.live')

export function live(value: unknown): unknown {
	try {
		const peek = (value as Record<symbol, unknown>)?.[LIVE]
		return typeof peek === 'function' ? peek() : value
	} catch {
		return undefined
	}
}

/**
 * The value only when the app really has it: a component, or a plain view name.
 * Anything else, including undefined, is refused so nothing undefined is drawn.
 */
export function usable<T>(value: T): T | undefined {
	const real = live(value)
	if (typeof real === 'function') return value
	if (typeof real === 'string' && real.length > 0) return value
	if (typeof real === 'object' && real !== null) return value
	return undefined
}
