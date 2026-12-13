/**
 * The plugin draws its own screens, so it needs its own colours. They are
 * pinned to Onyx - the same token values Discord's Onyx theme uses - whatever
 * theme the app is on. There is no theme picker on purpose.
 */
export const palette = {
	bg: '#000000',
	card: '#0a0a0c',
	row: '#101013',
	rowOff: '#0c0c0f',
	line: '#262629',
	text: '#d4d5d8',
	strong: '#f2f3f5',
	muted: '#81828a',
	dim: '#96979e',
	accent: '#f04a4a',
	onAccent: '#ffffff',
	off: '#2b2b31',
	ok: '#41a063',
	bad: '#eb5f5e',
}

/** 0xRRGGBB to #rrggbb, for the profile colour Discord stores as a number. */
export function hex(color: number | null | undefined): string | undefined {
	if (typeof color !== 'number' || Number.isNaN(color)) return undefined
	const value = Math.max(0, Math.min(0xffffff, Math.trunc(color)))
	return `#${value.toString(16).padStart(6, '0')}`
}
