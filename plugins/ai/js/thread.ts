/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The conversation, kept in the plugin's own storage so it is still there next
 * time he opens the chat. One thread, newest last, capped so it never grows
 * without a limit.
 */
import { settings, update } from './store'

export interface Quote {
	author: string
	content: string
}

export interface Message {
	id: string
	role: 'user' | 'ai'
	text: string
	at: number
	/** The message he replied to, when this one came from the sparkle. */
	quote?: Quote
	/** True when this AI message is a failure he can retry. */
	failed?: boolean
}

const MAX_MESSAGES = 200

/** How much of the thread goes to the model with a new question. */
export const HISTORY_LIMIT = 10

export function messages(): Message[] {
	const kept = settings().thread
	return Array.isArray(kept) ? kept : []
}

export function save(next: Message[]): void {
	update({ thread: next.slice(-MAX_MESSAGES) })
}

export function newId(): string {
	return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/** The turns the model sees before the new question, oldest first. */
export function historyFor(list: Message[], beforeId?: string): Array<{
	role: 'user' | 'assistant'
	content: string
}> {
	const at = beforeId ? list.findIndex(message => message.id === beforeId) : list.length
	const upto = at < 0 ? list : list.slice(0, at)
	return upto
		.filter(message => message.text.trim().length > 0 && !message.failed)
		.slice(-HISTORY_LIMIT)
		.map(message => ({
			role: message.role === 'user' ? ('user' as const) : ('assistant' as const),
			content: message.text,
		}))
}

/** The one line that asks the model about a quoted message. */
export function promptFor(quote: Quote | undefined, typed: string): string {
	const parts: string[] = []
	if (quote) parts.push(`${quote.author || 'Someone'} wrote: ${quote.content}`)
	if (typed.trim()) parts.push(typed.trim())
	return parts.join('\n\n')
}
