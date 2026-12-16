/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { findSnippet, settings } from './store'
import type { Snippet } from './store'

/** Discord's own draft type for the message bar. */
const CHANNEL_MESSAGE = 0
/** The word being typed at the very end of the draft. */
const LAST_WORD = /(^|\s)(\S+)$/

const stores = () => Stores as unknown as Record<string, any>

export function openChannel(): string | undefined {
	try {
		const id = stores()?.SelectedChannelStore?.getChannelId?.()
		return typeof id === 'string' ? id : undefined
	} catch {
		return undefined
	}
}

/** What is sitting in the message bar right now. */
export function draftOf(id: string): string {
	try {
		return String(stores()?.DraftStore?.getDraft?.(id, CHANNEL_MESSAGE) ?? '')
	} catch {
		return ''
	}
}

/** Puts new text in the message bar, the same way Discord's own draft save does. */
export function writeDraft(id: string, text: string): void {
	try {
		const draft = lookupModule(
			withProps('saveDraft', 'clearDraft') as never,
		) as unknown as Record<string, any>
		draft?.saveDraft?.(id, text, CHANNEL_MESSAGE)
	} catch (error) {
		noteError('saveDraft', error)
	}
	try {
		const inputs = lookupModule(
			withProps('getBestActiveInputForChannelId') as never,
		) as unknown as Record<string, any>
		const ref = inputs?.getBestActiveInputForChannelId?.(id)
		if (typeof ref?.setText === 'function') ref.setText(text)
	} catch (error) {
		noteError('input ref', error)
	}
}

export interface Suggestion {
	snippet: Snippet
	/** Where the word starts in the draft, so only that word is replaced. */
	start: number
	end: number
}

/** The phrase to offer, when the word being typed is a shortcut. */
export function suggestionFor(draft: string): Suggestion | undefined {
	if (!settings().enabled || !draft) return undefined
	const match = LAST_WORD.exec(draft)
	if (!match) return undefined
	const word = match[2]
	const snippet = findSnippet(word)
	if (!snippet) return undefined
	const end = draft.length
	return { snippet, start: end - word.length, end }
}

/** Puts the phrase in place of the shortcut that is being typed. */
export function applySuggestion(id: string, suggestion: Suggestion): void {
	const draft = draftOf(id)
	const next = `${draft.slice(0, suggestion.start)}${suggestion.snippet.text}${draft.slice(suggestion.end)}`
	writeDraft(id, next)
	log(`inserted ${suggestion.snippet.code}`)
}
