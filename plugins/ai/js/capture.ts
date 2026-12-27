/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * What the button sends: the message he is replying to, and what he has typed
 * in the message box. Both are read from Discord's own screens rather than
 * asked of him twice, and every read that fails writes a line to the log.
 */
import { cloneElement, isValidElement } from 'react'
import { log } from './log'

type Any = Record<string, any>

export interface Quoted {
	content: string
	author: string
	id: string | null
	at: number
}

/** How long a reply stays the one he means, in case the bar is never redrawn. */
const REPLY_TTL_MS = 20 * 60 * 1000

let typed = ''
let quoted: Quoted | null = null
let typedSeen = false

export function typedText(): string {
	return typed
}

export function resetTyped(): void {
	typed = ''
}

export function quotedMessage(): Quoted | null {
	if (!quoted) return null
	if (Date.now() - quoted.at > REPLY_TTL_MS) return null
	return quoted
}

/**
 * Walks the message box's render output. What is typed is recorded as it
 * changes, and the input's own handler keeps doing exactly what it did.
 */
export function scanComposer(node: unknown, depth = 0): unknown {
	if (depth > 14) return node

	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = scanComposer(child, depth + 1)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node
	const element = node as Any
	const props = element.props as Any | undefined
	if (!props) return node

	let nextProps: Any | null = null

	if (typeof props.onChangeText === 'function') {
		const original = props.onChangeText
		nextProps = {
			...props,
			onChangeText: (value: unknown) => {
				typed = typeof value === 'string' ? value : ''
				if (!typedSeen) {
					typedSeen = true
					log('reading the message box')
				}
				return original(value)
			},
		}
	} else if (typeof props.value === 'string' && typeof props.placeholder === 'string') {
		typed = props.value
	}

	const children = props.children
	const nextChildren =
		children === undefined ? children : scanComposer(children, depth + 1)
	if (nextChildren !== children) {
		nextProps = { ...(nextProps ?? props), children: nextChildren }
	}

	if (!nextProps) return node
	try {
		return cloneElement(element, nextProps)
	} catch {
		return node
	}
}

/** Reads the reply banner's own props, which is where the quoted message is. */
export function scanReply(props: unknown): void {
	const found = findMessage(props, 0)
	if (!found) return
	if (quoted && quoted.content === found.content && quoted.author === found.author) {
		quoted = { ...quoted, at: Date.now() }
		return
	}
	quoted = { ...found, at: Date.now() }
	log(`replying to ${found.author || 'someone'}`)
}

function findMessage(
	value: unknown,
	depth: number,
): { content: string; author: string; id: string | null } | null {
	if (depth > 6 || value == null || typeof value !== 'object') return null
	const node = value as Any

	const author = node.author
	if (typeof node.content === 'string' && author && typeof author === 'object') {
		const name =
			typeof author.globalName === 'string'
				? author.globalName
				: typeof author.username === 'string'
					? author.username
					: typeof author.name === 'string'
						? author.name
						: ''
		return {
			content: node.content,
			author: name,
			id: typeof node.id === 'string' ? node.id : null,
		}
	}

	for (const key of ['message', 'reply', 'repliedMessage', 'target', 'data', 'props']) {
		const found = findMessage(node[key], depth + 1)
		if (found) return found
	}
	return null
}
