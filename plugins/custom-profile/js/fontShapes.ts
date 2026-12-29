/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The sixteen display-name fonts, as shapes this screen can draw for itself.
 *
 * Discord's typefaces are bundled inside its own app and nothing in the client exposes a way to load one, so handing
 * a family name it has not registered draws in the default face and every tile ends up looking the same. Each font is
 * given the closest shape the platform's own families can make: a family, a weight, a slant, letter spacing and case.
 * The shape is approximate; the names and the ids are Discord's own.
 */

export interface FontShape {
	/** A family the platform has: Android's own generic families are always present */
	family: string;
	weight?: '400' | '500' | '600' | '700' | '800' | '900';
	style?: 'normal' | 'italic';
	letterSpacing?: number;
	transform?: 'none' | 'uppercase';
}

const SHAPES: Record<string, FontShape> = {
	Bangers: { family: 'sans-serif-condensed', weight: '800', letterSpacing: 0.5, transform: 'uppercase' },
	'Bio Rhyme': { family: 'serif', weight: '700', letterSpacing: 0.2 },
	'Cherry Bomb': { family: 'casual', weight: '700', letterSpacing: 0.6 },
	Chicle: { family: 'sans-serif', weight: '700', letterSpacing: 0.3 },
	Compagnon: { family: 'serif', weight: '400', style: 'italic', letterSpacing: 0.1 },
	'Museo Moderno': { family: 'sans-serif-medium', weight: '500', letterSpacing: 1.2 },
	'Neo Castel': { family: 'serif', weight: '600', letterSpacing: 1, transform: 'uppercase' },
	Pixelify: { family: 'monospace', weight: '700', letterSpacing: 1 },
	Ribes: { family: 'serif', weight: '400', style: 'italic', letterSpacing: 0.5 },
	Sinistre: { family: 'sans-serif-black', weight: '900', letterSpacing: -0.5 },
	Default: { family: 'sans-serif', weight: '400' },
	'Zilla Slab': { family: 'serif', weight: '500', letterSpacing: 0.15 },
	'Playpen Sans': { family: 'casual', weight: '400', letterSpacing: 0.2 },
	Orbitron: { family: 'sans-serif-condensed', weight: '700', letterSpacing: 2, transform: 'uppercase' },
	'New Rocker': { family: 'sans-serif-condensed', weight: '900', letterSpacing: 0.8 },
	Kalam: { family: 'cursive', weight: '400', letterSpacing: 0.3 },
};

/** The shape a font is drawn in, or undefined for no font at all */
export function fontShape(name?: string): FontShape | undefined {
	if (!name) return undefined;
	return SHAPES[name];
}

/** Every shape, for a check that no two of the sixteen draw the same */
/**
 * The family the tiles draw a font with: the same string the picker's own sample uses, so the one form we know the device
 * resolves is also the one handed to the client's component. These are the platform's own generic families, not assets
 * registered for our own Text, so any Text in the app - the client's included - resolves them.
 */
export function tileFamily(name: string | undefined): string | undefined {
	if (!name) return undefined
	return SHAPES[name]?.family
}

/** The weight and the other shape fields the tiles draw with, for a component that takes them the same way */
export function tileShape(name: string | undefined): FontShape | undefined {
	return name ? SHAPES[name] : undefined
}

export function fontShapes(): Record<string, FontShape> {
	return SHAPES;
}

/**
 * How a styled name is drawn, as text style props: the font as its shape, the first colour, and the effect as the
 * closest a plain text can come to it. Shared by our own preview and by the name drawn on screen, so both show the
 * same thing.
 *
 * The effects, one by one:
 *   Solid    the colour alone, no shadow
 *   Gradient the first colour with the second one pixel behind it, which reads as a soft two-tone edge
 *   Neon     a wide glow in the second colour around the letters
 *   Toon     a hard black edge two pixels down and right
 *   Pop      a harder black edge three pixels down and right
 *   Gummy    a soft light halo around the letters, the gummy look
 *   Prism    the second colour two pixels behind, at an angle, for a faceted edge
 */

/** Discord's own font and effect names, by the id it applies them with */
const FONT_NAMES: Record<number, string> = {
	1: 'Default', 2: 'Bio Rhyme', 3: 'Cherry Bomb', 4: 'Chicle', 5: 'Compagnon', 6: 'Museo Moderno', 7: 'Neo Castel',
	8: 'Pixelify', 9: 'Ribes', 10: 'Sinistre', 11: 'Bangers', 12: 'Zilla Slab', 13: 'Playpen Sans', 14: 'Orbitron',
	15: 'New Rocker', 16: 'Kalam',
}
const EFFECT_NAMES: Record<number, string> = { 1: 'Solid', 2: 'Gradient', 3: 'Neon', 4: 'Toon', 5: 'Pop', 6: 'Gummy', 7: 'Prism' }

/** The font a stored id names, and the effect a stored id names */
export function fontNameOf(id: number | undefined): string | undefined {
	return typeof id === 'number' ? FONT_NAMES[id] : undefined
}
export function effectNameOf(id: number | undefined): string | undefined {
	return typeof id === 'number' ? EFFECT_NAMES[id] : undefined
}

/**
 * What each effect that draws with the second colour falls back to when that colour cannot be seen. Toon and Pop draw a
 * black edge by design, and Solid draws nothing, so their second colour is left alone.
 */
const SECOND_COLOUR_DEFAULTS: Record<number, string> = { 2: '#ff7ad9', 3: '#b46bff', 6: '#ffb8dd', 7: '#7ad7ff' }

/**
 * The colours as they are handed to Discord: a second colour that is black or near-black is replaced by the effect's own
 * visible default, because a black glow on a dark background is an effect that is applied and invisible at the same time.
 * His own colour is kept whenever it can be seen.
 */
export function visibleStyleColours(effectId: number | undefined, colours: Array<number | undefined> | undefined): number[] {
	const list = Array.isArray(colours) ? colours.filter((value): value is number => typeof value === 'number') : []
	if (list.length < 2) return list
	const fallback = typeof effectId === 'number' ? SECOND_COLOUR_DEFAULTS[effectId] : undefined
	if (!fallback) return list
	const seen = visibleColour(`#${(list[1] & 0xffffff).toString(16).padStart(6, '0')}`, fallback)
	const next = [...list]
	next[1] = parseInt(seen.slice(1), 16)
	return next
}

/**
 * Whether a colour can be seen as a glow or an edge: a black, near-black or unreadable colour cannot, so the effect's own
 * default is used instead. His second colour is #000000 on his device, which made a black glow on a black background -
 * the effect was applied and invisible at the same time.
 */
export function visibleColour(colour: string | undefined, fallback: string): string {
	if (!colour || typeof colour !== 'string') return fallback;
	const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
	if (!match) return fallback;
	const hex = match[1].length === 3 ? match[1].split('').map(part => part + part).join('') : match[1];
	const r = parseInt(hex.slice(0, 2), 16) / 255;
	const g = parseInt(hex.slice(2, 4), 16) / 255;
	const b = parseInt(hex.slice(4, 6), 16) / 255;
	// Perceived brightness: anything darker than this reads as black against a dark background
	const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
	return brightness < 0.15 ? fallback : colour;
}

export function nameTextStyle({ font, effect, color, color2 }: { font?: string; effect?: string; color?: string; color2?: string; }): any {
	const text: any = { color: color ?? '#ffffff' };
	const shape = fontShape(font);
	if (shape) {
		text.fontFamily = shape.family;
		if (shape.weight) text.fontWeight = shape.weight;
		if (shape.style) text.fontStyle = shape.style;
		if (shape.letterSpacing !== undefined) text.letterSpacing = shape.letterSpacing;
		if (shape.transform) text.textTransform = shape.transform;
	}
	// An effect that needs a second colour gets a default of its own when none is set, rather than glowing or edging in
	// the letter colour: a shadow the same colour as the letters reads as no effect at all, which is what he saw.
	if (effect === 'Neon') {
		text.textShadowColor = visibleColour(color2, '#b46bff');
		text.textShadowRadius = 8;
		text.textShadowOffset = { width: 0, height: 0 };
	} else if (effect === 'Toon') {
		// A radius of zero draws no shadow at all on Android, which is why only Neon showed: every other effect here
		// had a hard edge with a zero radius and the phone drew nothing. One pixel keeps the edge and makes it draw.
		text.textShadowColor = '#000000';
		text.textShadowRadius = 1;
		text.textShadowOffset = { width: 2, height: 2 };
	} else if (effect === 'Pop') {
		text.textShadowColor = '#000000';
		text.textShadowRadius = 1;
		text.textShadowOffset = { width: 3, height: 3 };
	} else if (effect === 'Gummy') {
		text.textShadowColor = visibleColour(color2, '#ffb8dd');
		text.textShadowRadius = 4;
		text.textShadowOffset = { width: 0, height: 0 };
	} else if (effect === 'Gradient') {
		// Both colours have to show: the second one smeared behind the first, so the edge reads as a second tone
		text.textShadowColor = visibleColour(color2, '#ff7ad9');
		text.textShadowRadius = 2;
		text.textShadowOffset = { width: 1, height: 1 };
	} else if (effect === 'Prism') {
		text.textShadowColor = visibleColour(color2, '#7ad7ff');
		text.textShadowRadius = 1;
		text.textShadowOffset = { width: 2, height: 2 };
	}
	return text;
}

/**
 * How an effect is drawn without any shadow at all: the same text laid down a few times behind the letters, offset by a
 * pixel or two in the directions the effect needs. A shadow can be clipped, flattened or dropped by whatever wraps the
 * text - which is what happened in the editor - while copies are ordinary text and cannot be.
 *
 *   Solid    no copies, the letters alone
 *   Neon     eight copies a pixel out in every direction, plus four two pixels out on the diagonals: a wide glow
 *   Gummy    eight copies a pixel out: a soft halo
 *   Toon     one black copy two pixels down and right
 *   Pop      one black copy three pixels down and right
 *   Gradient one copy of colour 2 one pixel down and right
 *   Prism    one copy of colour 2 two pixels down and right
 */
export function effectCopies(effect: string | undefined, color2: string | undefined): Array<{ dx: number; dy: number; color: string; }> {
	const ring = (distance: number, color: string) => [
		{ dx: -distance, dy: 0, color },
		{ dx: distance, dy: 0, color },
		{ dx: 0, dy: -distance, color },
		{ dx: 0, dy: distance, color },
		{ dx: -distance, dy: -distance, color },
		{ dx: distance, dy: -distance, color },
		{ dx: -distance, dy: distance, color },
		{ dx: distance, dy: distance, color },
	];
	if (effect === 'Neon') {
		const glow = visibleColour(color2, '#b46bff');
		return [...ring(1, glow), ...ring(2, glow).filter((_, index) => index % 2 === 0)];
	}
	if (effect === 'Gummy') return ring(1, visibleColour(color2, '#ffb8dd'));
	if (effect === 'Toon') return [{ dx: 2, dy: 2, color: '#000000' }];
	if (effect === 'Pop') return [{ dx: 3, dy: 3, color: '#000000' }];
	if (effect === 'Gradient') return [{ dx: 1, dy: 1, color: visibleColour(color2, '#ff7ad9') }];
	if (effect === 'Prism') return [{ dx: 2, dy: 2, color: visibleColour(color2, '#7ad7ff') }];
	return [];
}
