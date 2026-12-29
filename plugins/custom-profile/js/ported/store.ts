/*
 * Custom Profile
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * What CustomProfile saves, per account as on the desktop client: each account's profile and whether it's on, its presets
 * and its badge layout.
 */

import { awaitStorage, createMMKVBackend, createStorage, wrapSync } from "../adapters/storage";

import { drawnData, loadPorted, portedLoaded, portedState, readFlat, readPorted, whenLoaded, writeFlat, writeSections, writeSection } from "../bridge";
import { getStore } from "../adapters/common";
import { log, noteError } from "../log";
import type { BadgeLayout } from "./badges";
import { type CustomProfileData, hasAnyCustomData, type SavedPreset } from "./data";

interface Saved {
    accounts: Record<string, CustomProfileData>;
    enabled: Record<string, boolean>;
    presets: Record<string, SavedPreset[]>;
    layouts: Record<string, BadgeLayout>;
}

export const saved = wrapSync(createStorage<Saved>(createMMKVBackend("ENDCORD_CUSTOM_PROFILE", { accounts: {}, enabled: {}, presets: {}, layouts: {} })));

export const loadSaved = () => awaitStorage(saved);

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? {}));

// Plain copies of what's saved, read on every user and profile lookup without going through the storage's proxies
let accounts: Record<string, CustomProfileData> = {};
let enabled: Record<string, boolean> = {};
let version = 0;
let onChange = () => { };

/** Changes whenever a saved profile does, so cached fake users and profiles are rebuilt */
export const dataVersion = () => version;

/** What runs after a save: CustomProfile redraws what shows the profiles */
export function setChangeHandler(handler: () => void) {
    onChange = handler;
}

export function syncFromStorage() {
    accounts = plain(saved.accounts ?? {});
    enabled = plain(saved.enabled ?? {});
    version++;
}

/**
 * The record as the document holds it, read again when this module was filled before the document was ready. A start
 * that read an unloaded document left the saved look invisible, and a save from that screen wrote the empty look back.
 */
function ensureSynced(): void {
    if (Object.keys(accounts).length) return;
    try {
        const stored = plain(saved.accounts ?? {});
        if (!Object.keys(stored).length) return;
        accounts = stored;
        enabled = plain(saved.enabled ?? {});
        version++;
    } catch {
        // Nothing read is nothing to add.
    }
}

export const myId = (): string | undefined => getStore("AuthenticationStore")?.getId?.() ?? undefined;

/** Another the client user's shared profile, while they're shown; set by CustomProfile when sharing starts */
let sharedProfileOf: (userId: string) => CustomProfileData | null = () => null;

export function setSharedProfiles(resolver: (userId: string) => CustomProfileData | null) {
    sharedProfileOf = resolver;
}

/** Shared profiles came in or changed: cached fake users and profiles are rebuilt */
export function bumpDataVersion() {
    version++;
}

/**
 * The custom profile shown for a user: one of your accounts that has one turned on comes first, as on the desktop client; the
 * account you're signed in to shows what's saved here, never what it shared from another device; anyone else, what
 * they shared with users
 */
export function getProfileDataFor(userId: string | null | undefined): CustomProfileData | null {
    if (!userId) return null;
    ensureSynced();
    if (enabled[userId]) {
        const data = accounts[userId];
        return hasAnyCustomData(data) ? data : null;
    }
    if (userId === myId()) return null;
    // As on the desktop client, whatever they shared: a profile that only turns Nitro off, or only sets a nameplate, is one too
    return sharedProfileOf(userId);
}

/** Whether the profile shown for a user is one saved on this phone, rather than one they shared */
export const isSavedHere = (userId: string | null | undefined) => {
    if (!userId) return false;
    ensureSynced();
    return !!enabled[userId];
};

/** The signed-in account and the profile it has on, to share with other users */
export function currentSharable(): { id: string; data: CustomProfileData | null; } | null {
    ensureSynced();
    const id = myId();
    if (!id) return null;
    return { id, data: enabled[id] && hasAnyCustomData(accounts[id]) ? plain(accounts[id]) : null };
}

export const accountData = (id: string): CustomProfileData => {
    ensureSynced();
    return plain(accounts[id] ?? {});
};

/**
 * Merges the fields the screen touched into the account's record. A value is written, an empty one removes that one
 * field, and every field the screen did not touch is left exactly as it was: saving one section can never wipe another.
 */
export function saveAccount(id: string, patch: CustomProfileData) {
    whenLoaded(() => {
        // Nothing to merge into and nothing to merge: a screen that opened before the record was read saves nothing
        const known = plain(saved.accounts ?? {});
        const empty = !Object.keys(known[id] ?? {}).length && !Object.keys(known).some(key => Object.keys(known[key] ?? {}).length)
        if (empty && !Object.keys(patch ?? {}).length) {
            log("save: nothing read and nothing to write, the record is left alone");
            return;
        }
        const accounts = plain(saved.accounts ?? {});
        // The record may live under another id than the one the screen holds: the signed-in account is not always the
        // id the editor was given. Merging into the real record is the whole point, so it is looked for by its fields.
        let owner = id;
        let record: Record<string, any> = { ...(accounts[owner] ?? {}) };
        if (!Object.keys(record).length) {
            const other = Object.keys(accounts).find(key => !!key && key !== owner && Object.keys(accounts[key] ?? {}).length > 0);
            if (other) {
                owner = other;
                record = { ...(accounts[other] ?? {}) };
                log(`save: the record lives under ${other}, not ${id}`);
            }
        }
        if (!Object.keys(record).length) {
            const drawn = drawnData();
            if (drawn && Object.keys(drawn).length) record = { ...(drawn as Record<string, any>) };
        }
        for (const [key, value] of Object.entries(patch)) {
            if (value === undefined || value === null || value === "") delete record[key];
            else record[key] = plain(value);
        }
        accounts[owner] = record as CustomProfileData;
        const enabled = { ...plain(saved.enabled ?? {}), [owner]: true };
        // One write for both sections: one entry in the document, one projection onto the drawn profile
        writeSections({ accounts, enabled });
        syncFromStorage();
        onChange();
        log(`save: ${Object.keys(patch).length} fields for ${owner}, record now ${Object.keys(record).length}`);
    });
}

export function replaceAccount(id: string, data: CustomProfileData) {
    whenLoaded(() => {
        if (!portedLoaded()) {
            log("presets: the document is not read yet, the record is left as it is");
            return;
        }
        // The record is replaced by the look being loaded, but the presets saved under it are not part of that look:
        // they were being dropped here, which is why the list was empty on the next run
        const kept = plain(saved.accounts?.[id] ?? readPorted().accounts?.[id] ?? {});
        const record: any = { ...plain(data) };
        // The list is looked for in the record and then in the flat key, because a build that wrote only one of the two
        // would otherwise lose it here: loading a preset replaces the look, never the presets saved beside it.
        const flat = readFlat(FLAT_PRESETS);
        const keptList = Array.isArray((kept as any).presets)
            ? (kept as any).presets
            : Array.isArray(flat) && flat.length
                ? flat
                : undefined;
        if (keptList) record.presets = plain(keptList);
        const accounts = { ...plain(saved.accounts ?? {}), [id]: record };
        const enabled = { ...plain(saved.enabled ?? {}), [id]: true };
        writeSections({ accounts, enabled });
        if (keptList) writeFlat(FLAT_PRESETS, plain(keptList));
        syncFromStorage();
        onChange();
    });
}

export function resetAccount(id: string) {
    whenLoaded(() => {
        const nextAccounts = plain(saved.accounts ?? {});
        const nextEnabled = plain(saved.enabled ?? {});
        delete nextAccounts[id];
        delete nextEnabled[id];
        writeSections({ accounts: nextAccounts, enabled: nextEnabled });
        syncFromStorage();
        onChange();
    });
}

/** Applies the saved profiles again without changing them */
export function repair() {
    syncFromStorage();
    onChange();
}

/**
 * The presets saved for an account. An older write could leave an index-keyed object where the list should be, so an
 * object is read as its values: the presets are in the document either way, and this is what makes them show up.
 */
/** The lists written this session, for the moment between a save and the document showing it */
const pendingPresets = new Map<string, SavedPreset[]>();
let presetsUnderSaid = false;

const FLAT_PRESETS = "savedPresets";

/** The preset list as the document holds it under one flat key, read at call time */
function flatPresets(): SavedPreset[] {
    try {
        const value = readFlat(FLAT_PRESETS);
        if (Array.isArray(value)) return plain(value);
    } catch {
        // Nothing saved there yet.
    }
    return [];
}

/**
 * The presets saved under one id. The account record is the single source: it is what survives a restart on this client.
 * The document's presets section is not read at all any more: an old build left a boolean there, and a boolean sitting
 * where a list belongs broke every read that looked at it.
 */
function presetsUnder(id: string): SavedPreset[] {
    try {
        const record = readPorted().accounts?.[id] as any;
        if (record && Array.isArray(record.presets) && record.presets.length) return plain(record.presets);
    } catch {
        // The flat key below still answers.
    }
    return flatPresets();
}

let readTraced = 0

export function presetsOf(id: string): SavedPreset[] {
    // The flat key first: it is the copy that survives a restart on this client
    const flat = flatPresets();
    if (flat.length) {
        pendingPresets.set(id, flat);
        return flat;
    }
    // A handle whose load has not resolved yet reads an empty document: it is asked to read, and the list saved this
    // session answers in the meantime instead of an empty one
    if (!portedLoaded()) {
        loadPorted()
        const pending = pendingPresets.get(id)
        if (pending && pending.length) return pending
    }
    // One line that names the expression, the keys it tried and what it got, so the next log settles this for good
    try {
        const recordKeys = Object.keys(plain(saved.accounts ?? {}))
        const sectionKeys = Object.keys(plain(saved.presets ?? {}))
        const byId = (plain(saved.presets ?? {}) as any)?.[id]
        const record = recordKeys.includes(id) ? (plain(saved.accounts ?? {}) as any)?.[id] : undefined
        if (readTraced < 6) {
            readTraced++
            log(`presets read: id=${typeof id}:${String(id).slice(0, 24) || "empty"} -> ${presetsUnder(id).length}; accounts keys: ${recordKeys.join(",") || "none"}; record.presets: ${Array.isArray(record?.presets) ? `array(${record.presets.length})` : String(record?.presets)}; flat savedPresets: ${Array.isArray(readFlat(FLAT_PRESETS)) ? `array(${(readFlat(FLAT_PRESETS) as any[]).length})` : String(readFlat(FLAT_PRESETS))}; ignored section: ${sectionKeys.join(",") || "none"}`)
        }
    } catch (error) {
        noteError("presets read trace", error)
    }
    // The screen's id and the id the record is stored under can differ: the signed-in account is not always the one the
    // editor was handed. The document holds the list either way, so it is looked for by its fields, not by one id.
    const direct = presetsUnder(id);
    if (direct.length) {
        pendingPresets.set(id, direct);
        return direct;
    }
    for (const other of [myId(), ...Object.keys(plain(saved.accounts ?? {}))]) {
        if (!other || other === id) continue;
        const found = presetsUnder(other);
        if (found.length) {
            if (!presetsUnderSaid) {
                presetsUnderSaid = true;
                log(`presets: the list is stored under ${other}, not ${id || "no id"}`);
            }
            pendingPresets.set(id, found);
            return found;
        }
    }
    const value = plain(saved.presets?.[id] ?? []);
    const list = Array.isArray(value) ? value : value && typeof value === "object" ? (Object.values(value) as SavedPreset[]) : [];
    if (list.length) {
        pendingPresets.set(id, list);
        return list;
    }
    // A preset saved a moment ago, before the document answered with it: the screen shows the save either way
    const pending = pendingPresets.get(id);
    return pending && pending.length ? pending : list;
}

/** Which accounts the document actually holds presets for, for the read line in the log */
export const presetKeys = (): string => Object.keys(plain(saved.presets ?? {})).join(", ") || "none";

export function setPresets(id: string, list: SavedPreset[], options?: { allowEmpty?: boolean }) {
    whenLoaded(() => {
        // A write made before the document was read would store this screen's empty list over the saved one
        if (!portedLoaded()) {
            log("presets: the document is not read yet, nothing written");
            return;
        }
        // Only a list is ever stored: a value that is not one (an older build could leave a flag there) is dropped
        if (!Array.isArray(list)) log(`presets: not a list (${typeof list}), storing an empty one`);
        const safe = Array.isArray(list) ? plain(list) : [];
        // An empty list over a stored one is a wipe. It is only written when the screen says it came from deleting the
        // last preset: a screen that opened before the list was read, or a retry, must never empty it.
        const held = presetsUnder(id);
        if (!safe.length && held.length && !options?.allowEmpty) {
            log(`presets: refusing to write an empty list over ${held.length}, nothing written`);
            return;
        }
        // One flat key holding the list itself, and the account record, which is what survives a restart. The document's
        // presets section is no longer written: an old build put a boolean there and that boolean broke every read.
        const write = () => {
            if (safe.length) pendingPresets.set(id, safe);
            else pendingPresets.delete(id);
            writeFlat(FLAT_PRESETS, safe);
            try {
                const ported = readPorted();
                const record = { ...(ported.accounts?.[id] ?? {}), presets: safe };
                writeSection("accounts", { ...ported.accounts, [id]: record });
            } catch (error) {
                noteError("presets: account record", error);
            }
        };
        write();
        // What the document holds now, not what it held a moment before the write
        const now = presetsOf(id).length;
        // The value itself, not just its length: a write that lands as the wrong shape says so here
        let shape = "nothing";
        try {
            const raw = plain(readPorted().accounts?.[id]?.presets ?? null);
            shape = Array.isArray(raw) ? `array(${raw.length})` : raw && typeof raw === "object" ? `object(${Object.keys(raw).join("/")})` : String(raw);
        } catch {
            shape = "unreadable";
        }
        log(`presets: stored ${now} for ${id}; value in document: ${shape}; ${portedState()}`);
        if (now !== safe.length) {
            // A write that did not land is tried once more, through the same two places, before the screen is closed on it
            setTimeout(() => {
                try {
                    write();
                    log(`presets: retried, ${presetsOf(id).length} for ${id}`);
                } catch (error) {
                    noteError("presets: retry", error);
                }
            }, 300);
        }
    });
}

export const layoutOf = (id: string | undefined): BadgeLayout => (id && plain(saved.layouts?.[id])) || {};

export function saveLayout(id: string, layout: BadgeLayout) {
    whenLoaded(() => { saved.layouts = { ...plain(saved.layouts ?? {}), [id]: plain(layout) }; });
}
