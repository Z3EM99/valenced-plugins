/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { findSnippet, settings } from './store'

/** Discord's own draft type for the message bar. */
const CHANNEL_MESSAGE = 0
/** A shortcut at the very end of the draft, followed by a space. */
const TRAILING = /(^|\s)([;؛])([A-Za-z0-9_\u0600-\u06FF]+)\s$/

const stores = () => Stores as unknown as Record<string, any>

let writing = false
let queued = false

function channelId(): string | undefined {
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
function writeDraft(id: string, text: string): void {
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
		else if (typeof ref?.clearText === 'function') ref.clearText()
	} catch (error) {
		noteError('input ref', error)
	}
}

/** Replaces a shortcut that was just finished with a space. */
export function checkDraft(): void {
	if (writing || !settings().enabled) return
	const id = channelId()
	if (!id) return
	const draft = draftOf(id)
	if (!draft) return

	const match = TRAILING.exec(draft)
	if (!match) return

	const snippet = findSnippet(`;${match[3]}`)
	if (!snippet) return

	const head = draft.slice(0, match.index + match[1].length)
	const next = `${head}${snippet.text} `
	writing = true
	writeDraft(id, next)
	log(`expanded ;${match[3]}`)
	setTimeout(() => {
		writing = false
	}, 80)
}

/** One check per keystroke burst, never in the middle of a render. */
export function queueCheck(): void {
	if (queued) return
	queued = true
	setTimeout(() => {
		queued = false
		try {
			checkDraft()
		} catch (error) {
			noteError('expand', error)
		}
	}, 40)
}

/** A message sent with only a shortcut becomes the phrase, as a safety net. */
export function expandMessage(content: string): string | undefined {
	if (!settings().enabled) return undefined
	const trimmed = content.trim()
	if (!/^[;؛]/.test(trimmed)) return undefined
	const snippet = findSnippet(trimmed)
	return snippet?.text
}
