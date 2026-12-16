/*
 * Part of Shortcuts, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'
import { findSnippet, settings } from './store'

/** Discord's own draft type for the message bar. */
const CHANNEL_MESSAGE = 0
/** The last word of the draft, when it has just been finished with a space. */
const TRAILING = /(^|\s)(\S+)\s$/

const stores = () => Stores as unknown as Record<string, any>

let writing = false
let queued = false
let listed = false

function channelId(): string | undefined {
	try {
		const id = stores()?.SelectedChannelStore?.getChannelId?.()
		return typeof id === 'string' ? id : undefined
	} catch {
		return undefined
	}
}

/** The live message bar object, the one Discord's own pickers type into. */
function inputRef(id: string): any {
	try {
		const inputs = lookupModule(
			withProps('getBestActiveInputForChannelId') as never,
		) as unknown as Record<string, any>
		return inputs?.getBestActiveInputForChannelId?.(id)
	} catch (error) {
		noteError('input lookup', error)
		return undefined
	}
}

/** What is sitting in the message bar right now. */
export function draftOf(id: string): string {
	const draftStore = stores()?.DraftStore
	try {
		const value = draftStore?.getDraft?.(id, CHANNEL_MESSAGE)
		if (typeof value === 'string') return value
	} catch (error) {
		noteError('getDraft', error)
	}
	try {
		const value = draftStore?.getDraft?.(id)
		if (typeof value === 'string') return value
	} catch {
		// Older signature, nothing there.
	}
	return ''
}

/** Tells Discord's draft store what the bar now holds. */
function syncDraft(id: string, text: string): boolean {
	try {
		const draft = lookupModule(
			withProps('saveDraft', 'clearDraft') as never,
		) as unknown as Record<string, any>
		if (typeof draft?.saveDraft === 'function') {
			draft.saveDraft(id, text, CHANNEL_MESSAGE)
			return true
		}
	} catch (error) {
		noteError('saveDraft', error)
	}
	try {
		const draftStore = stores()?.DraftStore
		if (typeof draftStore?.saveDraft === 'function') {
			draftStore.saveDraft(id, text, CHANNEL_MESSAGE)
			return true
		}
	} catch (error) {
		noteError('DraftStore.saveDraft', error)
	}
	return false
}

/**
 * Puts new text in the message bar. The route that took is logged, so a Copy
 * log says which one his build accepts.
 */
function writeDraft(id: string, text: string): string {
	const ref = inputRef(id)
	if (!listed) {
		listed = true
		try {
			const names = ref
				? Object.keys(ref).filter(name => typeof ref[name] === 'function')
				: []
			log(`message bar: ${names.length > 0 ? names.join(',') : 'not reachable'}`)
		} catch {
			// Nothing to list.
		}
	}

	if (typeof ref?.setText === 'function') {
		try {
			ref.setText(text)
			syncDraft(id, text)
			return 'setText'
		} catch (error) {
			noteError('setText', error)
		}
	}

	if (typeof ref?.clearText === 'function' && typeof ref?.insertText === 'function') {
		try {
			ref.clearText()
			ref.insertText(text)
			syncDraft(id, text)
			return 'clearText+insertText'
		} catch (error) {
			noteError('clear+insert', error)
		}
	}

	if (syncDraft(id, text)) return 'draft store'
	return 'failed'
}

/** Replaces a shortcut that was just finished with a space. */
export function checkDraft(): void {
	if (writing || !settings().enabled) return
	// With the toggle off the typing is left alone; the send button does the work.
	if (settings().expandAnywhere === false) return
	const id = channelId()
	if (!id) return
	const draft = draftOf(id)
	if (!draft) return

	const match = TRAILING.exec(draft)
	if (!match) return

	const snippet = findSnippet(match[2])
	if (!snippet) return

	const head = draft.slice(0, match.index + match[1].length)
	const next = `${head}${snippet.text} `
	writing = true
	const route = writeDraft(id, next)
	log(`expanded ${match[2]} via ${route}`)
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
	if (!trimmed || /\s/.test(trimmed)) return undefined
	const snippet = findSnippet(trimmed)
	return snippet?.text
}
