/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The sizes the colour row and the colour wheel take, worked out from the width
 * they are actually given, so they hold on a small phone, a tablet, in
 * landscape and under a large system font. Kept free of React Native imports so
 * the numbers can be checked on their own.
 */

/** Space between the eight circles in the colour row. */
export const ROW_GAP = 6
/** The most a circle in that row grows to. */
export const MAX_SWATCH = 40
/** The least a circle shrinks to, so it stays tappable. */
export const MIN_SWATCH = 24
/** The most the colour wheel grows to. */
export const MAX_WHEEL = 280
/** The least the colour wheel shrinks to. */
export const MIN_WHEEL = 120

/**
 * One circle's size, from the width the row was given. Eight of them always fit
 * the row, so the wheel button can never wrap onto a second line.
 */
export function swatchSize(rowWidth: number, windowWidth: number): number {
	const width = rowWidth > 0 ? rowWidth : windowWidth - 64
	const fit = Math.floor((width - ROW_GAP * 7) / 8)
	return Math.max(MIN_SWATCH, Math.min(MAX_SWATCH, fit))
}

/**
 * The colour wheel's size. It is a square, so it stays a circle, and it fits
 * both the sheet's width and a share of the screen height, so a landscape phone
 * gets a smaller wheel rather than a clipped one.
 */
export function wheelSize(
	sheetWidth: number,
	windowWidth: number,
	windowHeight: number,
): number {
	const inner = sheetWidth > 0 ? sheetWidth : windowWidth - 32
	const heightCap = Math.max(150, Math.round(windowHeight * 0.42))
	return Math.max(MIN_WHEEL, Math.min(MAX_WHEEL, inner, heightCap))
}
