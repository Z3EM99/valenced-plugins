/*
 * Part of Search Everywhere, which is free software under the GNU General
 * Public License, version 3 or later. See the LICENSE file at the repository
 * root.
 *
 * The sheet draws its own surfaces, so it carries its own colours: near black,
 * one raised card for the field, one accent for the match. They are pinned
 * whatever theme the app is on, the way the other plugin screens he approved
 * are.
 */
export const palette = {
	backdrop: 'rgba(0, 0, 0, 0.72)',
	sheet: '#08080a',
	card: '#131317',
	cardSoft: '#0d0d11',
	line: '#22222a',
	lineSoft: '#1a1a20',
	text: '#d5d6da',
	strong: '#f4f5f7',
	muted: '#82838b',
	dim: '#a0a1a8',
	accent: '#f04a4a',
	onAccent: '#ffffff',
	off: '#2b2b31',
	bad: '#eb5f5e',
}

export const metrics = {
	/** The sheet's own side padding. */
	pad: 16,
	/** How tall the results may grow, as a share of the screen. */
	share: 0.74,
	radius: 26,
}
