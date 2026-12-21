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

/**
 * Everything he can set on one piece, in one place, so a line, a field and a
 * button all answer to the same controls: colour, size, width, fade, hidden,
 * and where it sits - across and up, then scaled about its own middle.
 *
 * Scale is what really makes a thing smaller or bigger: the words, the button
 * and the field's box all shrink with it, where a font size alone would only
 * shrink the words inside a box that stayed as wide as Discord drew it.
 */
function lookStyle(entry: any): any {
	const style: any = {}
	if (entry.colour) style.color = entry.colour
	if (entry.size) style.fontSize = entry.size
	if (entry.w) style.width = `${Math.max(10, Math.min(100, entry.w))}%`
	if (entry.h) style.height = entry.h
	if (entry.opacity !== undefined && entry.opacity !== 1) style.opacity = Math.max(0, Math.min(1, entry.opacity))
	if (entry.hidden) style.display = 'none'
	const moves: any[] = []
	if (entry.x || entry.y) moves.push({ translateX: entry.x ?? 0 }, { translateY: entry.y ?? 0 })
	if (entry.scale && entry.scale !== 1) moves.push({ scale: entry.scale })
	if (moves.length) style.transform = moves
	return style
}

/** The same colour, see-through: only the fill fades, never what sits on it. */
function fadeColour(colour: string, alpha: number): string | null {
	const text = String(colour).trim()
	const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(text)
	if (hex) {
		const body = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1]
		const r = parseInt(body.slice(0, 2), 16)
		const g = parseInt(body.slice(2, 4), 16)
		const b = parseInt(body.slice(4, 6), 16)
		return `rgba(${r}, ${g}, ${b}, ${alpha})`
	}
	// A gradient fill fades by its first colour: the button keeps its shape and
	// only the paint goes thin.
	const first = /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)/.exec(text)
	if (first && first[0] !== text) return fadeColour(first[0], alpha)
	const rgba = /^rgba?\(([^)]+)\)$/.exec(text)
	if (rgba) {
		const parts = rgba[1].split(',').map(one => one.trim())
		if (parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
	}
	return null
}

/**
 * A style prop can be a function of the pressed state - Discord's buttons use
 * one. Buried inside an array it is not a style at all, and the button keeps
 * whatever it drew itself, so it is read here and handed over flat.
 */
function readStyle(style: any, pressed: boolean): any {
	if (typeof style !== 'function') return style
	try {
		return readStyle(style({ pressed, hovered: false, focused: false }), pressed)
	} catch {
		return null
	}
}

/** Held, nothing inside the button keeps a fill: not the button, not its plate. */
function clearFill(node: any): any {
	if (node == null) return node
	if (Array.isArray(node)) return node.map(clearFill)
	if (typeof node !== 'object' || !node.props) return node
	const children = node.props.children
	return React.cloneElement(node, {
		style: [readStyle(node.props.style, true), { backgroundColor: 'transparent' }],
		children: children ? clearFill(children) : children,
	})
}

/**
 * A button, held: its background goes clear while the finger is on it and comes
 * back the moment it lifts. The element itself is never swapped for another, so
 * Discord's own button keeps its handlers and its place.
 */
function PressedButton({ node, style, children, onPressIn, onPressOut }: any) {
	const [held, setHeld] = React.useState(false)
	return React.cloneElement(node, {
		...node.props,
		children: held ? clearFill(children) : children,
		onPressIn: (event: any) => {
			setHeld(true)
			onPressIn?.(event)
		},
		onPressOut: (event: any) => {
			setHeld(false)
			onPressOut?.(event)
		},
		// Discord's own button may never hand us onPressIn; the touch itself is
		// what a finger on his phone produces, so the touch is what we watch.
		onTouchStart: (event: any) => {
			setHeld(true)
			node.props?.onTouchStart?.(event)
		},
		onTouchEnd: (event: any) => {
			setHeld(false)
			node.props?.onTouchEnd?.(event)
		},
		onTouchCancel: (event: any) => {
			setHeld(false)
			node.props?.onTouchCancel?.(event)
		},
		style: [readStyle(node.props?.style, held), style, held ? { backgroundColor: 'transparent' } : null],
	})
}

/** One piece, as he set it: his words, colour, size, fade, width and place. */
function dressText(node: any, entry: any): any {
	const style = lookStyle(entry)
	const props: any = { ...node.props }
	if (Object.keys(style).length) props.style = [node.props?.style, style]
	if (entry.text) props.children = entry.text
	return React.cloneElement(node, props)
}

/**
 * The whole tree, dressed. `look` holds his entries keyed by Discord's own words.
 */
export function dressTree(node: any, look: ScreenLook, depth = 0, seen: Record<string, number> = {}): any {
	if (node == null || depth > 24) return node
	if (Array.isArray(node)) return node.map(child => dressTree(child, look, depth + 1, seen))
	if (typeof node !== 'object' || !node.props) return node

	const props = node.props
	const children = props.children
	const presses = typeof props.onPress === 'function' || typeof props.onPressIn === 'function' || props.role === 'button' || props.accessibilityRole === 'button'

	// A button first, because its offset belongs to the button and not to the
	// words inside it: dragging the Log In button must move the button, and its
	// label must ride along inside it.
	if (presses) {
		const label = wordsUnder(children).trim()
		const entry = Object.entries(look.words ?? {}).find(([words]) => words && (label === words || label.includes(words)))
		const button = Object.entries(look.buttons ?? {}).find(([words]) => words && (label === words || label.includes(words)))?.[1]
		// The label is dressed with the offset taken out, so it cannot slide out of
		// the button that is carrying it.
		// The button carries its own place and size; its label keeps only the words
		// and the colour, so nothing is moved or scaled twice.
		const own: any = entry?.[1] ?? {}
		const carries = Boolean(own.x || own.y || own.scale || own.w || own.hidden)
		const forChildren: ScreenLook = carries ? { ...look, words: { ...look.words, [entry[0]]: { ...own, x: 0, y: 0, scale: 1, w: undefined, hidden: false } } } : look
		const dressedChildren = children ? dressTree(children, forChildren, depth + 1, seen) : children
		const style: any = button ? buttonStyle(button, flatStyle(props.style)) : {}
		if (own.w) style.width = `${Math.max(10, Math.min(100, own.w))}%`
		if (own.h) style.height = own.h
		if (own.opacity !== undefined && own.opacity !== 1) style.opacity = Math.max(0, Math.min(1, own.opacity))
		if (own.hidden) style.display = 'none'
		const moves: any[] = []
		if (own.x || own.y) moves.push({ translateX: own.x ?? 0 }, { translateY: own.y ?? 0 })
		if (own.scale && own.scale !== 1) moves.push({ scale: own.scale })
		if (moves.length) style.transform = moves
		// The width is the button's, and the words spread across it: a wide button
		// with its label stuck on one side is not what he asked for.
		let shown = dressedChildren
		if (own.w && shown && typeof shown === 'object' && !Array.isArray(shown)) {
			shown = React.cloneElement(shown, { style: [shown.props?.style, { width: '100%', textAlign: 'center' }] })
		}
		return React.createElement(PressedButton, {
			key: node.key ?? undefined,
			node,
			style: Object.keys(style).length ? style : null,
			children: shown,
			onPressIn: props.onPressIn,
			onPressOut: props.onPressOut,
		})
	}

	const dressedChildren = children ? dressTree(children, look, depth + 1, seen) : children

	// The Phone / Email switch: the box he picks with, drawn by Discord as a row
	// of two words. It is found by those two words and shaped as one thing.
	const rowWords = wordsUnder(children).replace(/\s+/g, ' ').trim()
	const switchKey = Object.keys(look.words ?? {}).find((key) => {
		if (!key.includes('|')) return false
		return key.split('|').join('').toLowerCase() === rowWords.split(' ').join('').toLowerCase()
	})
	if (switchKey && typeof children !== 'string') {
		const entry: any = look.words?.[switchKey] ?? {}
		const style: any = lookStyle(entry)
		if (entry.box) {
			if (entry.box.fill) style.backgroundColor = entry.box.fill
			if (entry.box.border) style.borderColor = entry.box.border
			if (entry.box.radius !== undefined) style.borderRadius = entry.box.radius
		}
		const next: any = { ...props, children: dressTree(children, { ...look, words: { ...look.words, [switchKey]: { ...entry, hidden: false } } }, depth + 1, seen) }
		if (Object.keys(style).length) next.style = [props.style, style]
		return React.cloneElement(node, next)
	}

	// A button Discord draws without a press handler this plugin can see: the
	// words are the key, and the outermost node that draws exactly them carries
	// the shape he set.
	const buttonKey = Object.keys(look.buttons ?? {}).find((words) => words && rowWords === words)
	if (buttonKey && typeof children !== 'string') {
		const button: any = look.buttons?.[buttonKey] ?? {}
		const entry: any = look.words?.[buttonKey] ?? {}
		const style: any = buttonStyle(button, flatStyle(props.style))
		if (entry.w) style.width = `${Math.max(10, Math.min(100, entry.w))}%`
		if (entry.h) style.height = entry.h
		if (entry.opacity !== undefined && entry.opacity !== 1) style.opacity = Math.max(0, Math.min(1, entry.opacity))
		if (entry.hidden) style.display = 'none'
		const moves: any[] = []
		if (entry.x || entry.y) moves.push({ translateX: entry.x ?? 0 }, { translateY: entry.y ?? 0 })
		if (entry.scale && entry.scale !== 1) moves.push({ scale: entry.scale })
		if (moves.length) style.transform = moves
		const next: any = { ...props, children: dressedChildren }
		if (Object.keys(style).length) next.style = [props.style, style]
		return React.cloneElement(node, next)
	}

	// A line of words.
	const text = onlyText(node)
	if (text && look.words?.[text]) {
		return dressText({ ...node, props: { ...props, children: dressedChildren } }, look.words[text])
	}

	// A field: its placeholder is its words, and its box is its shape.
	// A field drawn inside the box that is the line: the box is what he styles, so
	// this one is left to the box's own paint.
	if (props.__lookInner) return React.cloneElement(node, { ...props, children: dressedChildren })
	const placeholder = typeof props.placeholder === 'string' ? props.placeholder : null
	// Two fields on one screen can carry the same words - the register screen
	// draws the same line for the email and the number. Each is its own line: the
	// first keeps the plain name, the next ones are numbered, so one can be moved
	// and coloured without the other moving with it.
	let fieldKey: string | null = null
	if (placeholder) {
		const seenSoFar = seen[placeholder] ?? 0
		seen[placeholder] = seenSoFar + 1
		fieldKey = seenSoFar === 0 ? placeholder : `${placeholder} #${seenSoFar + 1}`
	}
	if (placeholder && fieldKey && (look.words?.[fieldKey] ?? look.words?.[placeholder])) {
		const entry: any = look.words?.[fieldKey] ?? look.words?.[placeholder]
		const style: any = {}
		if (entry.box) {
			if (entry.box.fill) style.backgroundColor = entry.box.opacity !== undefined && entry.box.opacity !== 1 ? fadeColour(entry.box.fill, Math.max(0, Math.min(1, entry.box.opacity))) ?? entry.box.fill : entry.box.fill
			if (entry.box.border) style.borderColor = entry.box.border
			if (entry.box.radius !== undefined) style.borderRadius = entry.box.radius
		}
		Object.assign(style, lookStyle(entry))
		const next: any = { ...props, children: dressedChildren }
		if (entry.text) next.placeholder = entry.text
		if (entry.placeholderColour) next.placeholderTextColor = entry.placeholderColour
		if (Object.keys(style).length) next.style = [props.style, style]
		// The box he sees may be painted by the input or by a wrapper around it:
		// his colour goes on every surface inside the field, and the mark below
		// tells the wrapper around it to take the same paint.
		const marked: any = { ...next, __lookFill: entry.box?.fill, __lookRadius: entry.box?.radius, __lookColour: entry.colour, __lookKey: fieldKey }
		return paintField(React.cloneElement(node, marked), entry)
	}

	// A box drawn around a field is the surface he is looking at, so it takes his
	// fill too - but the field itself is lifted above it, or the box paints over
	// the words and the field reads as empty.
	const around = markedFill(dressedChildren)
	if (around) {
		const own = readStyle(props.style, false)
		if (own && own.backgroundColor) {
			const paint: any = {}
			if (around.fill) paint.backgroundColor = around.fill
			if (around.radius !== undefined) paint.borderRadius = around.radius
			if (Object.keys(paint).length) return React.cloneElement(node, { ...props, children: dressedChildren, style: [props.style, paint] })
		}
	}
	return React.cloneElement(node, { ...props, children: dressedChildren })
}

/** A box drawn around a field takes the field's own paint. */
function markedFill(node: any, depth = 0): any {
	if (node == null || depth > 8) return null
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = markedFill(child, depth + 1)
			if (found) return found
		}
		return null
	}
	if (typeof node !== 'object' || !node.props) return null
	if (node.props.__lookFill || node.props.__lookRadius !== undefined) {
		return { fill: node.props.__lookFill, radius: node.props.__lookRadius }
	}
	return markedFill(node.props.children, depth + 1)
}

/** A style prop, flat: arrays merged and functions read, so its colours can be seen. */
function flatStyle(style: any): any {
	const read = readStyle(style, false)
	if (Array.isArray(read)) return Object.assign({}, ...read.map(flatStyle).filter(Boolean))
	return read && typeof read === 'object' ? read : {}
}

/** His colour on the field's real surface, wherever Discord paints it. */
function paintField(node: any, entry: any, depth = 0): any {
	if (node == null || depth > 6) return node
	if (Array.isArray(node)) return node.map(child => paintField(child, entry, depth + 1))
	if (typeof node !== 'object' || !node.props) return node
	const paint: any = {}
	// The fill goes on the field itself, never on a box drawn around it: a wrapper
	// painted after the field sits over its words and they vanish.
	const isField = node.props.placeholder !== undefined || node.props.onChangeText !== undefined || node.props.value !== undefined
	if (isField && entry.box?.fill) {
		const alpha = entry.box.opacity !== undefined ? Math.max(0, Math.min(1, entry.box.opacity)) : 1
		paint.backgroundColor = alpha === 1 ? entry.box.fill : fadeColour(entry.box.fill, alpha) ?? entry.box.fill
	}
	if (isField && entry.box?.radius !== undefined) paint.borderRadius = entry.box.radius
	if (isField && entry.box?.border) paint.borderColor = entry.box.border
	// His colour is the words' colour, and the words stay his colour whatever the
	// fill is: the fill never becomes the text.
	if (isField && entry.colour) paint.color = entry.colour
	// Above any box drawn around it, so nothing paints over the words.
	if (isField) {
		paint.zIndex = 2
		paint.elevation = 2
	}
	const props: any = { ...node.props }
	if (Object.keys(paint).length) props.style = [readStyle(node.props.style, false), paint]
	if (entry.placeholderColour && (node.props.placeholder !== undefined || node.props.onChangeText !== undefined)) props.placeholderTextColor = entry.placeholderColour
	const children = node.props.children
	if (children) props.children = paintField(children, entry, depth + 1)
	return React.cloneElement(node, props)
}

function buttonStyle(button: any, own?: any): any {
	const style: any = {}
	// His fill if he set one; otherwise the colour Discord's own button paints, so
	// the fade has something to fade even before he picks a colour.
	const base = button.fill ?? own?.backgroundColor
	if (button.fill) style.backgroundColor = button.fill
	if (button.radius !== undefined) style.borderRadius = button.radius
	if (button.height) style.height = button.height
	// The button's own fade is the fill's, not the button's: an opacity on the
	// button would take the words down with it, and his words stay solid.
	if (button.opacity !== undefined && button.opacity !== 1 && base) {
		const faded = fadeColour(base, Math.max(0, Math.min(1, button.opacity)))
		if (faded) style.backgroundColor = faded
	}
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
