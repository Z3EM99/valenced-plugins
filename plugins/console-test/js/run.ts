/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The command box: the code he types runs in the app's own context, so it can
 * reach the modules Discord is using right now. The result is printed the way
 * a terminal prints it, and a throw is printed instead of being swallowed.
 *
 * The code sees the Valenced API as both `valenced` and `api`: `valenced` is
 * the name every plugin and every doc uses, `api` is kept so anything already
 * written against the box still runs. Both are put in place for the run and
 * taken away after it, and the real `valenced` is put back exactly as it was.
 */

import { nodeUtil } from '@valenced/externals/browserify'
import { push } from './buffer'
import { describe } from './capture'
import { redact } from './redact'
import { installShims } from './shims'
import { createWebClient } from './webclient'

type Any = Record<string, any>

export interface RunResult {
	ok: boolean
	text: string
}

/** A language tag a pasted block carries on its first line. */
const LANGUAGE_TAGS = new Set([
	'js',
	'javascript',
	'jsx',
	'ts',
	'typescript',
	'tsx',
	'json',
	'node',
	'sh',
	'bash',
])

/** A value as a terminal shows it. */
function inspectValue(value: unknown): string {
	try {
		const util = nodeUtil as Record<string, any> | undefined
		if (typeof util?.inspect === 'function') {
			const text = util.inspect(value, {
				depth: 3,
				maxArrayLength: 20,
				maxStringLength: 2000,
				breakLength: 100,
				colors: false,
				showHidden: false,
			})
			if (typeof text === 'string' && text.length > 0 && text !== '[object Object]') return text
		}
	} catch {}
	return describe(value)
}

function errorText(error: unknown): string {
	try {
		const stack = (error as Record<string, any>)?.stack
		if (typeof stack === 'string' && stack.length > 0) return stack
	} catch {}
	try {
		if (error instanceof Error) return `${error.name}: ${error.message}`
	} catch {}
	return describe(error)
}

/**
 * The code he pasted, without the markdown around it: a fenced block loses its
 * fences, and a bare `js` or `ts` on the first line is dropped instead of being
 * run as a variable.
 */
export function cleanSource(raw: string): string {
	let text = String(raw ?? '').replace(/\r\n/g, '\n').trim()

	// A pasted block arrives with its fences, and the first one usually carries
	// the language tag: ```js ... ```. Both fences go, wherever the tag sits.
	const isFence = (line: string) => /^\s*(```|~~~)\s*[A-Za-z]*\s*$/.test(line)
	if (text.length > 0) {
		const lines = text.split('\n')
		if (isFence(lines[0])) lines.shift()
		if (lines.length > 0 && isFence(lines[lines.length - 1])) lines.pop()
		text = lines.join('\n').trim()
	}

	// A bare tag on its own first line, without a fence around it.
	const lines = text.split('\n')
	if (lines.length > 0 && LANGUAGE_TAGS.has(lines[0].trim().toLowerCase())) {
		text = lines.slice(1).join('\n').trim()
	}

	return text
}

/** True when there is nothing to run: empty, or only comments. */
function isNothing(source: string): boolean {
	try {
		const withoutComments = source
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/^\s*\/\/.*$/gm, '')
			.trim()
		return withoutComments.length === 0
	} catch {
		return source.trim().length === 0
	}
}

function finish(result: RunResult): RunResult {
	try {
		push('cmd', result.ok ? 'result' : 'error', redact(result.text))
	} catch {}
	return { ok: result.ok, text: redact(result.text) }
}

/**
 * Runs one command in the global scope, with the Valenced API in reach under
 * both names.
 */
export async function runCommand(code: string): Promise<RunResult> {
	const source = cleanSource(code)

	if (source.length === 0) {
		return finish({ ok: false, text: 'Nothing to run: the box is empty.' })
	}
	if (isNothing(source)) {
		return finish({ ok: false, text: 'Nothing to run: that is only a comment.' })
	}

	const api = (valenced as unknown as Record<string, any>)?.unscoped ?? (valenced as unknown as Record<string, any>)
	const host = globalThis as Record<string, any>
	const hadValenced = Object.prototype.hasOwnProperty.call(host, 'valenced')
	const beforeValenced = hadValenced ? host.valenced : undefined
	const hadApi = Object.prototype.hasOwnProperty.call(host, 'api')
	const beforeApi = hadApi ? host.api : undefined

	const restore = () => {
		try {
			if (hadValenced) host.valenced = beforeValenced
			else delete host.valenced
		} catch {}
		try {
			if (hadApi) host.api = beforeApi
			else delete host.api
		} catch {}
	}

	let restoreShims: (() => void) | undefined
	const webClient = createWebClient()

	const isSyntaxError = (error: unknown) => {
		try {
			return (
				(error as Any)?.name === 'SyntaxError' ||
				/^SyntaxError\b/.test(String((error as Any)?.message ?? '')) ||
				/SyntaxError/.test(String((error as Any)?.stack ?? ''))
			)
		} catch {
			return false
		}
	}

	try {
		let raw: unknown
		let plainError: unknown
		try {
			host.valenced = api
			host.api = api
			restoreShims = installShims({ asWebClient: webClient.toggle })

			const globalsSet = host.valenced === api && host.api === api

			const plain = () => {
				if (globalsSet) {
					// biome-ignore lint/security/noGlobalEval: this screen exists to evaluate what he types.
					return (0, eval)(`${source}\n//# sourceURL=Valenced:Console`)
				}
				// The client would not let the names be set globally, so the code is
				// wrapped in a function whose two parameters carry them instead.
				// biome-ignore lint/security/noGlobalEval: this screen exists to evaluate what he types.
				const body = (0, eval)(`(function (valenced, api) {\n${source}\n})`)
				return typeof body === 'function' ? body(api, api) : body
			}

			// A console accepts a top-level return; plain evaluation does not. It is
			// tried first and always, so nothing that already worked changes.
			const wrapped = () => {
				// biome-ignore lint/security/noGlobalEval: this screen exists to evaluate what he types.
				const body = (0, eval)(`(function (valenced, api) {\n${source}\n})`)
				return typeof body === 'function' ? body(api, api) : body
			}

			try {
				raw = plain()
			} catch (error) {
				plainError = error
				if (!isSyntaxError(error)) throw error
				try {
					raw = wrapped()
				} catch {
					// Both forms failed: the plain attempt's error is the one that
					// matches what he typed.
					throw plainError
				}
			}
		} finally {
			try {
				webClient.restore()
			} catch {}
			try {
				restoreShims?.()
			} catch {}
			restore()
		}

		const value = await (raw as Promise<unknown>)
		return finish({ ok: true, text: inspectValue(value) })
	} catch (error) {
		return finish({ ok: false, text: errorText(error) })
	}
}
