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
export function fontShapes(): Record<string, FontShape> {
	return SHAPES;
}
