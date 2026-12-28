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
// Discord's own tables, as the desktop client's enum has them: sixteen fonts and seven effects. The client's enum is
// still read first for the names, but the set of styles is this one, so a merged table cannot put an effect in the fonts.
const FONT_IDS: Array<[number, string]> = [
    [1, "Bangers"], [2, "Bio Rhyme"], [3, "Cherry Bomb"], [4, "Chicle"], [5, "Compagnon"], [6, "Museo Moderno"],
    [7, "Neo Castel"], [8, "Pixelify"], [9, "Ribes"], [10, "Sinistre"], [11, "Default"], [12, "Zilla Slab"],
    [13, "Playpen Sans"], [14, "Orbitron"], [15, "New Rocker"], [16, "Kalam"],
];
const EFFECT_IDS: Array<[number, string]> = [
    [1, "Solid"], [2, "Gradient"], [3, "Neon"], [4, "Toon"], [5, "Pop"], [6, "Gummy"], [7, "Prism"],
];

const EFFECT_NAMES = new Set(EFFECT_IDS.map(([, name]) => name));
// Names that are never a font, including the effect names older builds used ("Glow" is a Neon variant there)
const NEVER_FONT = new Set([...EFFECT_NAMES, "Glow"]);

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
/**
 * The client's own name for a style id, when its enum has one and it is the right kind of style: a merged table names a
 * font id after an effect, and taking that name is what put Solid and Glow back in the fonts list.
 */
function named(table: NameStyleOption[], id: number, fallback: string, kind: "font" | "effect"): string {
    const name = table.find(option => option.id === id)?.name;
    if (!name) return fallback;
    const isEffect = EFFECT_NAMES.has(name);
    if (kind === "font" ? NEVER_FONT.has(name) : !isEffect) return fallback;
    return name;
}

export const nameFonts = () => {
    const table = both().fonts;
    return FONT_IDS.map(([id, name]) => ({ id, name: named(table, id, name, "font") }));
};

export const nameEffects = () => {
    const table = both().effects;
    return EFFECT_IDS.map(([id, name]) => ({ id, name: named(table, id, name, "effect") }));
};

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
