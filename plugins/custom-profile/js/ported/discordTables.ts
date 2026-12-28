/*
 * Endcord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Discord's own tables of what a profile can show: display name fonts and effects, and nameplate colors. The editor
 * offers what's in them, and a shared profile is only handed to Discord's drawing code with values they have: a value
 * Discord has no entry for could stop it drawing a name or the member list, for everyone who sees that profile.
 */

import { findByProps } from "../adapters/metro";

export interface NameStyleOption {
    id: number;
    /** "Cherry Bomb", from Discord's "CHERRY_BOMB" */
    name: string;
}

/** The nameplate colors Discord had when this was written, for while its own table can't be found */
export const KNOWN_PALETTES: ReadonlySet<string> = new Set(["crimson", "berry", "sky", "teal", "forest", "bubble_gum", "violet", "cobalt", "clover", "lemon", "white", "black"]);

/**
 * An enum of Discord's, read by its own name: newer builds keep DisplayNameFont and DisplayNameEffect on one module,
 * so the name is looked for on any module that carries it. Nothing is guessed from member names: a module found that
 * way can be any table that happens to share them, and its entries are not styles Discord has.
 */
function enumOf(named: string): unknown {
    try {
        const found = findByProps(named)?.[named];
        if (found && typeof found === "object") return found;
    } catch {
        // Not on this build.
    }
    return undefined;
}

/**
 * A TypeScript enum's names and numbers. It also maps the numbers back to the names, and holds TEST_ entries and an
 * UNSPECIFIED of Discord's own, none of which are a style anyone picks.
 *
 * What comes back is checked before it is offered: a list that does not look like one of Discord's small enums (names
 * in capitals, small whole numbers, a few dozen at most) is not offered at all, because offering a name Discord has no
 * entry for lets a profile be saved that cannot be drawn.
 */
function options(values: unknown): NameStyleOption[] {
    if (!values || typeof values !== "object") return [];
    const pairs = Object.entries(values)
        .filter((entry): entry is [string, number] => Number.isInteger(entry[1]) && /^[A-Z][A-Z0-9_]*$/.test(entry[0])
            && !entry[0].startsWith("TEST") && entry[0] !== "UNSPECIFIED");
    if (!pairs.length || pairs.length > 40) return [];
    if (pairs.some(([, id]) => id < 0 || id > 99)) return [];
    return pairs.map(([key, id]) => ({ id, name: key.toLowerCase().split("_").filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(" ") }));
}

/**
 * The two enums, split apart. On this client both names can answer from one module, and the lists then carry each
 * other's entries: that is where the fonts list got Solid, Gradient, Neon, Toon, Pop, Glow, Prism and Gummy, and why
 * picking one of them stored a font id Discord has no font for and its own screen drew blank cards.
 */
const EFFECT_NAMES = new Set(["Solid", "Gradient", "Neon", "Toon", "Pop", "Glow", "Prism"]);

function both(): { fonts: NameStyleOption[]; effects: NameStyleOption[]; } {
    const fonts = options(enumOf("DisplayNameFont"));
    const effects = options(enumOf("DisplayNameEffect"));
    // One table answering for both: the effect names are known, so the split is made by name
    if (fonts.length && effects.length && fonts.length === effects.length && fonts.every((font, at) => font.id === effects[at].id && font.name === effects[at].name)) {
        return {
            fonts: fonts.filter(font => !EFFECT_NAMES.has(font.name)),
            effects: fonts.filter(font => EFFECT_NAMES.has(font.name)),
        };
    }
    const effectNames = new Set(effects.map(effect => effect.name));
    const fontNames = new Set(fonts.map(font => font.name));
    return {
        fonts: fonts.filter(font => !effectNames.has(font.name)),
        effects: effects.filter(effect => !fontNames.has(effect.name)),
    };
}

// Discord's own display name fonts are twelve, and this client's table answers with more once both enums are merged
export const nameFonts = () => both().fonts.slice(0, 12);
export const nameEffects = () => both().effects;

/** Whether an id is one the client can actually apply, so nothing is stored that its own screen cannot draw */
export function knownStyle(kind: "font" | "effect", id: number | undefined): boolean {
    if (typeof id !== "number") return false;
    return (kind === "font" ? nameFonts() : nameEffects()).some(option => option.id === id);
}

/** Discord's nameplate color names, from its own table, or null while that can't be found */
export function nameplatePalettes(): Set<string> | null {
    try {
        const table = findByProps("NAMEPLATE_PALETTES")?.NAMEPLATE_PALETTES;
        if (table && typeof table === "object") {
            const names = Object.keys(table).filter(name => /^[a-z_]{1,40}$/.test(name));
            if (names.length) return new Set(names);
        }
    } catch { }
    return null;
}
