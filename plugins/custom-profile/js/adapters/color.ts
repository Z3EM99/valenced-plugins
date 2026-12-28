/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Discord's theme tokens, as this build's dark theme draws them. The ported
 * screen names two or three tokens per colour, the first one it wants; the
 * first one this table knows wins, the same way Discord's own lookup behaves.
 */
const TOKENS: Record<string, string> = {
	BACKGROUND_BASE_LOWER: '#0b0b0d',
	BACKGROUND_BASE_LOW: '#111214',
	BACKGROUND_BASE: '#000000',
	BACKGROUND_MOD_SUBTLE: '#1a1b1e',
	BACKGROUND_MOD_NORMAL: '#1e1f22',
	BACKGROUND_MOD_STRONG: '#232428',
	BACKGROUND_MOD_SUBTLE_ALT: '#16171a',
	BORDER_SUBTLE: '#2c2e33',
	BORDER_STRONG: '#3a3c42',
	TEXT_DEFAULT: '#f2f3f5',
	TEXT_NORMAL: '#dbdee1',
	TEXT_SUBTLE: '#b9bbbe',
	TEXT_MUTED: '#8a8d93',
	ICON_DEFAULT: '#b9bbbe',
	INTERACTIVE_ICON_DEFAULT: '#b9bbbe',
	INTERACTIVE_NORMAL: '#b9bbbe',
	BRAND_500: '#5865f2',
	RED_400: '#ed4245',
}

export function semanticColorOf(...names: string[]): string {
	for (const name of names) {
		if (Object.prototype.hasOwnProperty.call(TOKENS, name)) return TOKENS[name]
	}
	return '#8a8d93'
}
