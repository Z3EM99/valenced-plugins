/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The calendar draws its own surfaces, so it carries its own colours: near
 * black, one raised card, one accent. They are pinned whatever theme the app is
 * on, the way the other plugin screens he approved are.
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
	/** The band behind the chosen row of a wheel, and its edge. */
	band: '#1d1d25',
	bandLine: '#2e2e38',
	bad: '#eb5f5e',
}

/** The sheet's own measurements, so the grid stays square on any screen. */
export const metrics = {
	/** The sheet's own side padding. */
	pad: 18,
	/** The raised card's padding around the grid. */
	cardPad: 8,
	/** The extra padding on each grid row, inside the card. */
	rowPad: 2,
	/** Between two day cells, across and down. */
	gap: 4,
	/** Between two rows of days. */
	rowGap: 2,
	maxCell: 54,
	radius: 26,
}
