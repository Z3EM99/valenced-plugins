/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The page's colours: the palette the Settings > Valenced pages sit on, so the
 * Console looks like part of the app rather than a window on top of it.
 */
export const palette = {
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
	good: '#3ddc84',
	warn: '#f0a44a',
	info: '#4aa3f0',
	teal: '#35c2a8',
	onAccent: '#ffffff',
	off: '#2b2b31',
	bad: '#eb5f5e',
}

/** The tag colour for a level or a stream. */
export function toneFor(level: string): string {
	switch (level) {
		case 'error':
			return palette.accent
		case 'warn':
			return palette.warn
		case 'event':
			return palette.info
		case 'net':
			return palette.teal
		case 'cmd':
			return palette.good
		default:
			return palette.muted
	}
}
