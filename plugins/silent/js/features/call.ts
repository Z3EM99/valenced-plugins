/*
 * Silent Call, from the silent call part of "Better Calls" by Palm (https://github.com/PalmDevs),
 * ported to Valenced by MarkLong0467 (https://github.com/MarkLong0467/EskimoPlugins).
 * Copyright (C) Palm. Changed for the combined Silent plugin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details, in the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown

const RING_URL = /\/channels\/([^/?#]+)\/call\/ring(?:[/?#]|$)/

/** What Discord expects back from a ring it sent, for one it is not sending. */
const NOTHING_SENT = () =>
	Promise.resolve({ ok: true, status: 204, body: undefined, headers: {} })

interface Http {
	post(request: { url?: unknown }, ...rest: unknown[]): unknown
}

function httpObjectsOf(exports: unknown): Http[] {
	const module = exports as
		| {
				post?: unknown
				HTTP?: { post?: unknown }
				default?: { post?: unknown; HTTP?: { post?: unknown } }
		  }
		| null
		| undefined
	const candidates = [
		module,
		module?.HTTP,
		module?.default,
		module?.default?.HTTP,
	]
	return candidates.filter(
		(candidate): candidate is Http =>
			!!candidate && typeof candidate.post === 'function',
	)
}

export function installSilentCall(cleanup: Cleanup, on: () => boolean): void {
	const patched = new WeakSet<object>()

	const patch = (exports: unknown) => {
		for (const http of httpObjectsOf(exports)) {
			if (patched.has(http)) continue
			patched.add(http)
			cleanup(
				instead(
					http,
					'post',
					function (
						this: unknown,
						args: any[],
						original: (...a: any[]) => any,
					) {
						try {
							const url = String(args[0]?.url ?? '')
							if (on() && RING_URL.test(url)) {
								log('call: a ring was stopped')
								return NOTHING_SENT()
							}
						} catch (error) {
							noteError('call', error)
						}
						return original.apply(this, args)
					},
				),
			)
		}
	}

	cleanup(getModules(withProps<any>('HTTPResponseError', 'get'), patch))
	// The same object by another way, in case the first search does not find it.
	cleanup(getModules(withProps<any>('get', 'post', 'del', 'patch'), patch))
}
