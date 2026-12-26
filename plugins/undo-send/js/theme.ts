/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The chip draws its own surface, so it carries its own colours: the same near
 * black, raised card and single accent as Jump to Date, so the two read as one
 * set on his phone rather than two plugins that happen to live side by side.
 */
export const palette = {
	card: '#131317',
	line: '#22222a',
	text: '#d5d6da',
	muted: '#82838b',
	accent: '#f04a4a',
	bad: '#eb5f5e',
}

export const metrics = {
	/** The chip's own height: one line of text, with the rail under it. */
	height: 30,
	radius: 15,
	/** Between the chip and the edge of the screen. */
	inset: 12,
	/** Above the chip, so it never touches the message above it. */
	room: 6,
	/** Below the chip, so it stands clear of the message bar instead of on it. */
	lift: 34,
	/** Between two waiting chips, so a stack reads as separate messages. */
	stack: 6,
	/** How tall the stack may grow before it scrolls instead of covering the chat. */
	stackMax: 320,
	/** The draining line's thickness. */
	rail: 2,
}
