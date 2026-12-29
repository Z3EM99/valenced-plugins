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

/*
 * The styles are these two tables, and nothing else. They are the desktop client's own enum: sixteen fonts and seven
 * effects, in the order and with the ids it uses. This client's DisplayNameFont and DisplayNameEffect can answer from
 * one merged module, so reading its names is what once put Solid, Gradient, Neon, Toon, Pop, Glow, Prism and Gummy in
 * the fonts list and stored font ids Discord has no font for, which drew blank cards on its own screen.
 *
 * The ids are also what a saved style is handed to Discord as, so a value outside these tables is never stored: the
 * name a style is shown under here is the same one its id has on the desktop client.
 */
const FONT_IDS: Array<[number, string]> = [
    [1, "Default"], [2, "Bio Rhyme"], [3, "Cherry Bomb"], [4, "Chicle"], [5, "Compagnon"], [6, "Museo Moderno"],
    [7, "Neo Castel"], [8, "Pixelify"], [9, "Ribes"], [10, "Sinistre"], [11, "Bangers"], [12, "Zilla Slab"],
    [13, "Playpen Sans"], [14, "Orbitron"], [15, "New Rocker"], [16, "Kalam"],
];
const EFFECT_IDS: Array<[number, string]> = [
    [1, "Solid"], [2, "Gradient"], [3, "Neon"], [4, "Toon"], [5, "Pop"], [6, "Gummy"], [7, "Prism"],
];

/** The sixteen fonts the picker offers, by the id Discord applies them with */
export const nameFonts = (): NameStyleOption[] => FONT_IDS.map(([id, name]) => ({ id, name }));

/** The seven effects the picker offers: Solid, Gradient, Neon, Toon, Pop, Gummy and Prism */
export const nameEffects = (): NameStyleOption[] => EFFECT_IDS.map(([id, name]) => ({ id, name }));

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
