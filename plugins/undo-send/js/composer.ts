/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Putting the message back where it came from.
 *
 * The composer is Discord's own, and its handle exposes the two things needed:
 * `insertText`, which the formatting toolbar in this same repository already
 * uses to put a marker in, and `focus`. The handle arrives as a prop of the
 * command manager that sits beside the message bar, so it is read there and
 * kept; nothing about the bar itself is patched.
 */
import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator, FilterScopes } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from './log'

type Any = Record<string, any>

interface Handle {
	insertText?: (text: string) => void
	focus?: () => void
}

let handle: { current?: Handle } | null = null
let looked = false

/** A module whose component carries this name, however it was wrapped. */
function withComponentNamed(name: string): Any {
	const filter = createFilterGenerator(
		([wanted], _id, exports: Any) => {
			const type = exports?.type
			if (typeof type === 'function') {
				if (type.displayName === wanted || type.name === wanted) return true
			}
			const fallback = exports?.default
			const inner = typeof fallback === 'function' ? fallback : fallback?.type
			return (
				typeof inner === 'function' &&
				(inner.displayName === wanted || inner.name === wanted)
			)
		},
		([wanted]) => `com.z3em99.undo-send.composer(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (wanted: string) => Any
	return filter(name)
}

/**
 * Keeps the composer's handle the first time it is handed to the manager.
 * Called once at start; a build without that component simply has no handle,
 * and Undo says so in the log instead of pretending the text came back.
 */
export function installComposer(cleanup: (fn: () => unknown) => unknown): void {
	if (looked) return
	looked = true
	try {
		cleanup(
			getModules(withComponentNamed('ChatInputAppCommandManager'), (exports: Any) => {
				const host = exports?.default ?? exports
				const key =
					typeof host?.type === 'function'
						? 'type'
						: typeof host === 'function'
							? null
							: null
				const target = key ? host : host
				try {
					cleanup(
						instead(target, key ?? 'type', function (
							this: unknown,
							args: Any[],
							original: (...params: Any[]) => Any,
						) {
							try {
								const props = args?.[0]
								const ref = props?.chatInputRef
								if (ref && !handle) {
									handle = ref
									log('the composer handle was found')
								}
							} catch (error) {
								noteError('composer', error)
							}
							return Reflect.apply(original, this, args)
						}),
					)
				} catch (error) {
					noteError('composer patch', error)
				}
			}),
		)
	} catch (error) {
		noteError('composer lookup', error)
	}
}

/** Puts the held text back into the composer. True when it went back. */
export function restoreText(text: string): boolean {
	const input = handle?.current
	if (!input) {
		log('no composer handle was found, so the text was not put back')
		return false
	}
	try {
		if (typeof input.insertText === 'function') {
			input.insertText(text)
			input.focus?.()
			log('the text went back into the composer')
			return true
		}
	} catch (error) {
		noteError('composer', error)
	}
	log('the composer handle has no insertText, so the text was not put back')
	return false
}
