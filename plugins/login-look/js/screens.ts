/**
 * Dressing Discord's own Log In and Register screens.
 *
 * Those screens are not ours. The plugin never rebuilds them: it takes the
 * element tree Discord hands it, finds the pieces he asked to change, and hands
 * back a copy with different words and different style props. Every handler,
 * every input, every callback stays exactly where Discord put it, so a field
 * still takes typing, Next still advances and Log In still logs in. What changes
 * is what a piece says and how it looks.
 *
 * A piece is found by the words it draws, not by where it sits: a tree has no
 * names, and the words are the only thing on these screens that is the same in
 * every build. That is also why an unknown line is left alone rather than
 * guessed at.
 *
 * Position is an offset, not a re-layout: a piece is drawn a few points from
 * where Discord puts it, with a transform. It keeps its place in the form, so
 * nothing about the form's behaviour moves with it.
 */

import { React } from '@valenced/react'
import type { ScreenLook } from './store'

/** Every string under a node, joined, for matching a button by its label. */
function wordsUnder(node: any, depth = 0): string {
	if (node == null || depth > 10) return ''
	if (typeof node === 'string' || typeof node === 'number') return String(node)
	if (Array.isArray(node)) return node.map(child => wordsUnder(child, depth + 1)).join(' ')
	const props = node?.props
	if (!props) return ''
	return wordsUnder(props.children, depth + 1)
}

/** The plain text of a node, when it draws exactly one string. */
function onlyText(node: any): string | null {
	const children = node?.props?.children
	if (typeof children === 'string') return children
	if (Array.isArray(children) && children.length === 1 && typeof children[0] === 'string') return children[0]
	return null
}

function styleOf(node: any): any {
	const style = node?.props?.style
	if (!style) return {}
	return Object.assign({}, ...[style].flat(Infinity).filter(Boolean))
}

/** One piece, as he set it: his words, colour, size, fade and offset. */
function dressText(node: any, entry: any): any {
	const style: any = {}
	if (entry.colour) style.color = entry.colour
	if (entry.size) style.fontSize = entry.size
	if (entry.opacity !== undefined && entry.opacity !== 1) style.opacity = Math.max(0, Math.min(1, entry.opacity))
	if (entry.x || entry.y) style.transform = [{ translateX: entry.x ?? 0 }, { translateY: entry.y ?? 0 }]
	const props: any = { ...node.props }
	if (Object.keys(style).length) props.style = [node.props?.style, style]
	if (entry.text) props.children = entry.text
	return React.cloneElement(node, props)
}

/**
 * The whole tree, dressed. `look` holds his entries keyed by Discord's own words.
 */
export function dressTree(node: any, look: ScreenLook, depth = 0): any {
	if (node == null || depth > 24) return node
	if (Array.isArray(node)) return node.map(child => dressTree(child, look, depth + 1))
	if (typeof node !== 'object' || !node.props) return node

	const props = node.props
	const children = props.children
	const dressedChildren = children ? dressTree(children, look, depth + 1) : children

	// A line of words.
	const text = onlyText(node)
	if (text && look.words?.[text]) {
		const copy = dressText({ ...node, props: { ...props, children: dressedChildren } }, look.words[text])
		return copy
	}

	// A field: its placeholder is its words, and its box is its shape.
	const placeholder = typeof props.placeholder === 'string' ? props.placeholder : null
	if (placeholder && look.words?.[placeholder]) {
		const entry: any = look.words[placeholder]
		const style: any = {}
		if (entry.box) {
			if (entry.box.fill) style.backgroundColor = entry.box.fill
			if (entry.box.border) style.borderColor = entry.box.border
			if (entry.box.radius !== undefined) style.borderRadius = entry.box.radius
		}
		if (entry.colour) style.color = entry.colour
		const next: any = { ...props, children: dressedChildren }
		if (entry.text) next.placeholder = entry.text
		if (entry.placeholderColour) next.placeholderTextColor = entry.placeholderColour
		if (Object.keys(style).length) next.style = [props.style, style]
		return React.cloneElement(node, next)
	}

	// A button: the thing that presses, found by the words it draws. Only a node
	// that takes a press can be a button - otherwise every container holding the
	// label would be painted too.
	const presses = typeof props.onPress === 'function' || typeof props.onPressIn === 'function' || props.role === 'button' || props.accessibilityRole === 'button'
	const label = wordsUnder(dressedChildren).trim()
	const button = presses ? Object.entries(look.buttons ?? {}).find(([words]) => words && (label === words || label.includes(words)))?.[1] : undefined
	const nextProps: any = { ...props, children: dressedChildren }
	if (button) Object.assign(nextProps, { style: [props.style, buttonStyle(button)] })
	return React.cloneElement(node, nextProps)
}

function buttonStyle(button: any): any {
	const style: any = {}
	if (button.fill) style.backgroundColor = button.fill
	if (button.radius !== undefined) style.borderRadius = button.radius
	if (button.height) style.height = button.height
	return style
}

/** The lines this tree actually draws, so the log can say what is there to edit. */
export function linesIn(node: any, found: string[] = [], depth = 0): string[] {
	if (node == null || depth > 24) return found
	if (Array.isArray(node)) {
		for (const child of node) linesIn(child, found, depth + 1)
		return found
	}
	if (typeof node !== 'object' || !node.props) return found
	const text = onlyText(node)
	if (text && text.trim() && !found.includes(text)) found.push(text)
	const placeholder = node.props.placeholder
	if (typeof placeholder === 'string' && placeholder.trim() && !found.includes(placeholder)) found.push(placeholder)
	linesIn(node.props.children, found, depth + 1)
	return found
}
