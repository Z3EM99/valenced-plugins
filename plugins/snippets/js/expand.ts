/*
 * Part of Shortcuts, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { log } from './log'
import { findSnippet, settings } from './store'

/** Splits a message into words and the spaces between them. */
const TOKENS = /(\s+)/

/**
 * The message as it will actually be sent. Every shortcut in it is replaced,
 * wherever it sits, unless the toggle says whole messages only.
 */
export function expandMessage(content: string): string | undefined {
	if (!settings().enabled || !content) return undefined

	// Whole message only: the message has to be the shortcut and nothing else.
	if (settings().expandAnywhere === false) {
		const snippet = findSnippet(content.trim())
		return snippet ? snippet.text : undefined
	}

	let replaced = 0
	const out = content
		.split(TOKENS)
		.map(token => {
			if (!token || /^\s+$/.test(token)) return token
			const snippet = findSnippet(token)
			if (!snippet) return token
			replaced += 1
			return snippet.text
		})
		.join('')

	if (replaced === 0) return undefined
	log(`expanded ${replaced} shortcut${replaced === 1 ? '' : 's'} on send`)
	return out
}
