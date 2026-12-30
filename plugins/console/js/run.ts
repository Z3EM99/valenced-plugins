/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The command box: the code he types runs in the app's own context, so it can
 * reach the modules Discord is using right now. The result is printed the way
 * a terminal prints it, and a throw is printed instead of being swallowed.
 */

import { nodeUtil } from '@valenced/externals/browserify'
import { push } from './buffer'
import { describe } from './capture'
import { redact } from './redact'

export interface RunResult {
	ok: boolean
	text: string
}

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
			return typeof text === 'string' ? text : String(text)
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
 * Runs one command. The code is evaluated in the global scope, so it sees the
 * same globals the app does, `valenced` included.
 */
export async function runCommand(code: string): Promise<RunResult> {
	const source = String(code ?? '').trim()
	if (source.length === 0) {
		return { ok: false, text: 'Type something to run.' }
	}

	let result: RunResult
	try {
		const key = `_consoleApi${Math.random().toString(36).slice(2, 10)}`
		let raw: unknown
		try {
			;(globalThis as Record<string, any>)[key] = (valenced as unknown as Record<string, any>)?.unscoped ?? valenced
			// biome-ignore lint/security/noGlobalEval: this screen exists to evaluate what he types.
			raw = (0, eval)(`var api=${key};undefined;\n${source}\n//# sourceURL=Valenced:Console`)
		} finally {
			try {
				delete (globalThis as Record<string, any>)[key]
			} catch {}
		}

		const value = await (raw as Promise<unknown>)
		result = { ok: true, text: inspectValue(value) }
	} catch (error) {
		result = { ok: false, text: errorText(error) }
	}

	try {
		push('cmd', result.ok ? 'result' : 'error', redact(result.text))
	} catch {}
	return { ok: result.ok, text: redact(result.text) }
}
