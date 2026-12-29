/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * One rule, in a file of its own so the harness can test it without a phone: when
 * is a layout width worth a re-render?
 *
 * The settings screen measures its sliders and its colour wheel with onLayout. A
 * host view lays itself out again when its props change, and writing a new width
 * into state changes its props, so setting the same width back is what made the
 * screen draw itself over and over - a hundred draws in a few seconds, with a log
 * line each time. A width that has not moved is not news.
 */

/** Half a dp, below which two widths are the same width. */
const SAME = 0.5

/**
 * Whether `next` is a width worth putting into state, given the one already there.
 * Nothing measurable, nothing new, and nothing under half a dp apart are all false.
 */
export function widthChanged(last: number, next: number): boolean {
	if (typeof next !== 'number' || !Number.isFinite(next)) return false
	if (!(next > 0)) return false
	if (typeof last !== 'number' || !Number.isFinite(last)) return true
	return Math.abs(next - last) >= SAME
}
