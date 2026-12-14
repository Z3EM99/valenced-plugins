/**
 * Silent Call - from the silent call part of Better Calls
 * (MarkLong0467/EskimoPlugins), which ports PalmDevs' Revenge plugin, GPL-3.0.
 *
 * Every way Discord has of ringing a DM ends in one request,
 * `POST /channels/<id>/call/ring`. Stopping that request means the call connects
 * and the other person's phone never rings. Discord's HTTP module exports `post`
 * twice, once on the module and once on an `HTTP` object the call code uses, so
 * both are watched.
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
