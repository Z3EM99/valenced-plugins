import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { after } from '@valenced/patcher'

/**
 * Discord renders message text natively: JS parses a message into a content tree, the chat
 * list gets it as JSON, and Kotlin turns it into a SpannableStringBuilder. Nothing in that
 * path isolates a run of text, so an Arabic message that mixes in numbers, English words or
 * punctuation is laid out with the wrong base direction: the sentence reorders and its
 * closing mark lands on the wrong side.
 *
 * Discord already has the fix. `modules/bidi/IsolateString.tsx` exports FSI and PDI and an
 * `isolate()` helper, and the message parser calls it, but only when it builds the plain
 * string for a push notification. The message list never gets it. So the plugin wraps the
 * text the list is about to render in the same two characters.
 */
const FSI = '\u2068'
const PDI = '\u2069'

/**
 * Any strong right-to-left character: Hebrew, Arabic, Syriac, Thaana, NKo, and the Arabic
 * presentation forms. A message without one of these is left exactly as it is.
 */
const RTL =
	/[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u07C0-\u07FF\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/

/** The row type that carries rendered message content. */
const MESSAGE_ROW = 1

/**
 * Isolates one text node's string, line by line.
 *
 * Per line, not once per message: a bidi paragraph ends at a newline, so an isolate opened
 * on the first line would be closed by it and the rest of the message would be unprotected.
 *
 * Returns null when nothing changed, so callers can keep the original node and the original
 * array, which keeps the parsed-content cache and everything else that holds it untouched.
 */
function isolateText(text: string): string | null {
	if (!RTL.test(text)) return null
	// Already isolated, such as when a row is generated twice from the same parsed content.
	if (text.startsWith(FSI) && text.endsWith(PDI)) return null

	let changed = false
	const lines = text.split('\n').map(line => {
		if (!line || !RTL.test(line) || line.startsWith(FSI)) return line
		changed = true
		return FSI + line + PDI
	})

	return changed ? lines.join('\n') : null
}

/** Isolates one content node, recursing into the containers that hold more nodes. */
function isolateNode(node: any): any {
	if (!node || typeof node !== 'object') return node

	const type = node.type

	// A text node: the only leaf whose `content` is the string that gets drawn. Code blocks
	// and inline code also carry a string there, which is why the type is checked first.
	if ((type === 'text' || type == null) && typeof node.content === 'string') {
		const isolated = isolateText(node.content)
		return isolated === null ? node : { ...node, content: isolated }
	}

	// Lists keep their children as an array of arrays.
	if (Array.isArray(node.items)) {
		let changed = false
		const items = node.items.map((item: unknown) => {
			if (!Array.isArray(item)) return item
			const next = isolateNodes(item)
			if (!next) return item
			changed = true
			return next
		})
		if (changed) return { ...node, items }
	}

	for (const key of ['content', 'inContent']) {
		const children = node[key]
		if (!Array.isArray(children)) continue
		const next = isolateNodes(children)
		if (next) return { ...node, [key]: next }
	}

	return node
}

/** Isolates a node list, copying only when a node actually changed. */
function isolateNodes(nodes: unknown[]): unknown[] | null {
	let changed = false
	const next = nodes.map(node => {
		const isolated = isolateNode(node)
		if (isolated !== node) changed = true
		return isolated
	})

	return changed ? next : null
}

/**
 * Isolates a row's message and its reply preview, without touching either object in place.
 * The message object is the one Discord keeps in its stores, so writing to it would put
 * invisible characters into what gets copied, searched and edited.
 */
function isolateMessage(message: any): any {
	let changed = false

	let content = message.content
	if (Array.isArray(content)) {
		const next = isolateNodes(content)
		if (next) {
			content = next
			changed = true
		}
	}

	let referencedMessage = message.referencedMessage
	if (referencedMessage?.message) {
		const next = isolateMessage(referencedMessage.message)
		if (next !== referencedMessage.message) {
			referencedMessage = { ...referencedMessage, message: next }
			changed = true
		}
	}

	if (!changed) return message
	return { ...message, content, referencedMessage }
}

/** Isolates a generated row, if it is a message row. */
function isolateRow(row: any): any {
	if (!row || row.type !== MESSAGE_ROW || !row.message) return row

	const message = isolateMessage(row.message)
	return message === row.message ? row : { ...row, message }
}

export default plugin({
	start({ cleanup, logger, plugin }) {
		// One error is enough to report; a chat that renders thousands of rows must not
		// fill the log with the same failure.
		let reported = false

		cleanup(
			getModules(withName<any>('RowManager'), RowManager => {
				const prototype = RowManager?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					logger.warn('RowManager.generate is missing, Arabic Text Fix is inactive')
					return
				}

				cleanup(
					after(prototype, 'generate', (_args, row) => {
						try {
							return isolateRow(row)
						} catch (error) {
							if (!reported) {
								reported = true
								plugin.reportError(`Arabic Text Fix: ${String(error)}`)
							}
							return row
						}
					}),
				)

				logger.log('Arabic Text Fix: isolating Arabic message text')
			}),
		)
	},
})
