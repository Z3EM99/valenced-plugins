/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin draws its own cards and its own sheet, so it carries its own
 * colours: the dark the app uses, one raised card, one accent.
 */
export const palette = {
	sheet: '#2b2d31',
	card: 'rgba(255, 255, 255, 0.045)',
	cardSoft: 'rgba(255, 255, 255, 0.055)',
	field: 'rgba(255, 255, 255, 0.08)',
	on: 'rgba(255, 255, 255, 0.30)',
	text: '#f2f3f5',
	strong: '#ffffff',
	body: '#dbdee1',
	muted: '#949ba4',
	dim: '#7d838c',
	accent: '#5865f2',
	accentSoft: 'rgba(88, 101, 242, 0.18)',
	line: 'rgba(255, 255, 255, 0.07)',
	danger: '#ed4245',
	ok: '#23a55a',
	backdrop: 'rgba(0, 0, 0, 0.6)',
}

export const metrics = {
	pad: 16,
	radius: 12,
	sheetRadius: 20,
}
