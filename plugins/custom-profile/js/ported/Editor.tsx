/*
 * Endcord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * CustomProfile's editor: Endcord PC's Custom Profile window, as a page.
 */

import { t } from "../adapters/i18n";
import { attempt, log, noteError } from "../log";
import { findAssetId } from "../adapters/assets";
import { showToast } from "../adapters/toasts";
import { findByProps, findByPropsAll } from "../adapters/metro";
import { FluxUtils } from "../adapters/common";
import { Button, Stack, TableRow, TableRowGroup, TableSwitchRow, Text, TextInput } from "../adapters/components";
import { semanticColorOf } from "../adapters/color";
import { bottomBarPadding, layoutWidth, useEdgeInsets } from "../adapters/insets";
import { createStyles, TextStyleSheet } from "../adapters/styles";
import { Component, memo as reactMemo, type ReactNode, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, PixelRatio, Pressable, ScrollView, Text as PlainText, useWindowDimensions, View } from "react-native";

import { getStore } from "../adapters/common";
import { toastError } from "../adapters/hooks";
import { choose, confirmAction, pickColor, pickDate, prompt } from "../adapters/dialogs";
import {
    AVATAR_DECORATIONS, BADGES, BOOST_ICONS, BOOST_LABELS, CollectibleType, type CustomProfileData, type DisplayNameStyles, getDecorationPngUrl, getDecorationUrl, getFrameLayerUrl, getNameplateUrl,
    GIFT_IDS, GIFT_TIER_NAMES, NITRO_LEVELS, OLD_NAME_BADGE_ICON, type SavedPreset, shopThumbnail, SPECIAL_BADGES, TIERED_BADGES, VOID_TIERS
} from "./data";
import { knownStyle, nameEffects, nameFonts } from "./discordTables";
import { nameTextStyle } from "../fontShapes";
import { badgeTypeId } from "./badges";
import JoinCard from "./JoinCard";
import { directoryTierIcons, logNameDiagnostics, onNameDrawerCaptured, setPreviewLook, styledDisplayNameElement, styledUsernameElement } from "../render";
import { shareMyProfile } from "./publish";
import { dataToProfile } from "../bridge";
import { accountData, currentSharable, layoutOf, myId, presetKeys, presetsOf, repair, replaceAccount, resetAccount, saveAccount, saveLayout, setPresets } from "./store";

const BRAND = "#5865f2";

const useStyles = createStyles({
    sectionLabel: {
        textTransform: "uppercase",
        letterSpacing: 0.6,
    },
    wrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
    },
    pill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: 99,
        borderWidth: 1.5,
        borderColor: semanticColorOf("BORDER_SUBTLE", "BACKGROUND_MOD_STRONG", "BACKGROUND_MOD_NORMAL"),
        backgroundColor: semanticColorOf("BACKGROUND_MOD_SUBTLE", "BACKGROUND_MOD_NORMAL", "BACKGROUND_BASE_LOW"),
    },
    pillOn: {
        borderColor: BRAND,
        backgroundColor: "rgba(88, 101, 242, 0.2)",
    },
    // The editor draws a few hundred labels in pills and tiles; plain text styled like Discord's costs a fraction of
    // its Text component
    pillLabel: {
        ...TextStyleSheet["text-xs/medium"],
        color: semanticColorOf("TEXT_MUTED", "TEXT_SUBTLE"),
    },
    pillLabelOn: {
        ...TextStyleSheet["text-xs/bold"],
        color: semanticColorOf("TEXT_DEFAULT", "TEXT_NORMAL"),
    },
    tile: {
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderWidth: 1.5,
        borderColor: semanticColorOf("BORDER_SUBTLE", "BACKGROUND_MOD_STRONG", "BACKGROUND_MOD_NORMAL"),
        backgroundColor: semanticColorOf("BACKGROUND_MOD_SUBTLE", "BACKGROUND_MOD_NORMAL", "BACKGROUND_BASE_LOW"),
    },
    effectTile: {
        borderRadius: 8,
        padding: 2,
    },
    effectImage: {
        position: "absolute",
        top: 2,
        left: 2,
        right: 2,
        bottom: 2,
        borderRadius: 6,
    },
    effectName: {
        ...TextStyleSheet["text-xxs/semibold"],
        position: "absolute",
        left: 3,
        right: 3,
        bottom: 3,
        textAlign: "center",
        paddingHorizontal: 2,
        paddingVertical: 1,
        borderRadius: 4,
        overflow: "hidden",
        backgroundColor: "rgba(0, 0, 0, 0.55)",
        color: "#ffffff",
    },
    // The box around the preview, not the text itself: the text carries the effect style and nothing of the client's
    // own text style, because that base style is what was swallowing the shadow and leaving every effect invisible
    namePreviewBox: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 8,
        overflow: "visible",
        backgroundColor: "rgba(0, 0, 0, 0.25)",
    },
    namePreview: {
        fontSize: 24,
        overflow: "visible",
    },
    divider: {
        height: 1,
        backgroundColor: semanticColorOf("BORDER_SUBTLE", "BACKGROUND_MOD_NORMAL", "BACKGROUND_MOD_STRONG"),
    },
    footer: {
        gap: 8,
        paddingTop: 10,
        borderTopWidth: 1,
        borderTopColor: semanticColorOf("BORDER_SUBTLE", "BACKGROUND_MOD_NORMAL", "BACKGROUND_MOD_STRONG"),
        backgroundColor: semanticColorOf("BACKGROUND_BASE_LOWER", "BACKGROUND_BASE_LOW"),
    },
    footerRow: {
        flexDirection: "row",
        gap: 8,
    },
});

/**
 * One section of the screen, drawn on its own. A throw inside it is caught here, written to the log with the section's
 * name, and the rest of the editor still opens: one broken part must never cost the whole screen.
 */
class Part extends Component<{ name: string; children: ReactNode; }, { failed: boolean; }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: unknown) {
        noteError(`part ${this.props.name}`, error);
    }
    render() {
        return this.state.failed ? null : this.props.children;
    }
}

function SectionLabel({ children }: { children: ReactNode; }) {
    const styles = useStyles();
    return <Text variant="text-xs/bold" color="text-muted" style={styles.sectionLabel}>{children}</Text>;
}

function Divider() {
    return <View style={useStyles().divider} />;
}

/**
 * A component that only redraws when its props change, where the runtime offers
 * that, and the plain component where it does not: the call is made while the
 * plugin is loading, so it must never be the thing that throws there.
 */
function remember<T>(component: T): T {
    try {
        return typeof reactMemo === "function" ? reactMemo(component as never) as unknown as T : component;
    } catch {
        return component;
    }
}

const Pill = remember(function Pill({ label, icon, active, onPress }: { label: string; icon?: string; active: boolean; onPress: () => void; }) {
    const styles = useStyles();
    return <Pressable onPress={onPress} style={[styles.pill, active && styles.pillOn]} accessibilityRole="button" accessibilityState={{ selected: active }}>
        {icon ? <Image source={{ uri: icon }} style={{ width: 16, height: 16 }} resizeMode="contain" resizeMethod="resize" /> : null}
        <PlainText style={active ? styles.pillLabelOn : styles.pillLabel}>{label}</PlainText>
    </Pressable>;
});

function ImageField({ label, value, onChange, isAvatar }: { label: string; value: string; onChange: (v: string) => void; isAvatar?: boolean; }) {
    return <Stack spacing={8}>
        <SectionLabel>{label}</SectionLabel>
        {value ? <View style={{ alignItems: isAvatar ? "center" : "stretch" }}>
            <Image
                source={{ uri: value }}
                resizeMode="cover"
                resizeMethod="resize"
                style={isAvatar
                    ? { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: BRAND }
                    : { width: "100%", height: 100, borderRadius: 8 }}
            />
        </View> : null}
        <TextInput
            placeholder={t("Image URL...")}
            value={value.startsWith("data:") ? "" : value}
            onChange={onChange}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            isClearable={true}
        />
        {value ? <View style={{ flexDirection: "row", gap: 8 }}>
            <Button size="sm" variant="destructive" text={t("Delete")} icon={findAssetId("TrashIcon")} onPress={() => onChange("")} grow={true} />
        </View> : null}
    </Stack>;
}

const toHex = (n?: number) => n != null ? `#${n.toString(16).padStart(6, "0")}` : "";

function ColorField({ label, value, placeholder, onChange }: { label: string; value?: number; placeholder: string; onChange: (v?: number) => void; }) {
    const [text, setText] = useState(toHex(value));
    useEffect(() => setText(toHex(value)), [value]);
    const hex = text.replace("#", "");
    const valid = !text || text === "#" || /^[0-9a-f]{6}$/i.test(hex);
    return <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text variant="text-xs/medium" color="text-muted" style={{ width: 56 }}>{label}</Text>
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Choose a color")}
            onPress={() => {
                try {
                    pickColor(value ?? parseInt(placeholder.slice(1, 7), 16), onChange);
                } catch (e) {
                    toastError(e);
                }
            }}
            style={{ width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: toHex(value) || placeholder.split(" ")[0] }}
        >
            <Image source={findAssetId("PencilIcon")} style={{ width: 18, height: 18, tintColor: "#ffffff" }} />
        </Pressable>
        <View style={{ flex: 1 }}>
            <TextInput
                value={text}
                placeholder={placeholder}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={7}
                isClearable={true}
                state={valid ? undefined : "error"}
                onChange={(v: string) => {
                    setText(v);
                    const h = v.replace("#", "");
                    const n = parseInt(h, 16);
                    if (!Number.isNaN(n) && h.length === 6) onChange(n);
                    else if (!v || v === "#") onChange(undefined);
                }}
            />
        </View>
    </View>;
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v?: string) => void; }) {
    const pick = () => {
        try {
            pickDate({ title: label, value, min: "2000-01-01", onPick: onChange });
        } catch (e) {
            toastError(e);
        }
    };
    return <Stack spacing={8}>
        <SectionLabel>{label}</SectionLabel>
        <View style={{ flexDirection: "row", gap: 8 }}>
            <Button size="md" variant="secondary" text={value || t("Choose a date")} icon={findAssetId("CalendarIcon")} onPress={pick} grow={true} />
            {value ? <Button size="md" variant="destructive" text={t("Delete")} icon={findAssetId("TrashIcon")} onPress={() => onChange(undefined)} /> : null}
        </View>
    </Stack>;
}

let presetsTraced = false;

function PresetsBar({ accountId, currentData, onLoad }: { accountId: string; currentData: CustomProfileData; onLoad: (data: CustomProfileData) => void; }) {
    // The first section drawn inside the editor, so the first two lines of a log say how far the screen got
    const styles = useStyles();
    // The account the presets belong to. The screen can draw before the signed-in id is known, and a preset saved under
    // "" is one that is not there when the id arrives: the signed-in account answers instead.
    const owner = accountId || myId() || "";
    const readPresets = () => {
        try {
            const saved = presetsOf(owner);
            return Array.isArray(saved) ? saved : [];
        } catch (error) {
            noteError("presets: read", error);
            return [];
        }
    };
    const [presets, setLocal] = useState<SavedPreset[]>(readPresets);
    useEffect(() => {
        const found = readPresets();
        log(`presets: read ${found.length} for ${owner}; document holds: ${presetKeys()}`);
        setLocal(found);
    }, [owner]);

    const update = (next: SavedPreset[], options?: { allowEmpty?: boolean }) => {
        try {
            setPresets(owner, next, options);
            setLocal(next);
            log(`presets: wrote ${next.length} for ${owner}: ${next.map(p => p.name).join(", ") || "none"}`);
        } catch (error) {
            noteError("presets: write", error);
        }
    };
    const savePreset = () => { log("presets: save tapped"); prompt({
        title: t("Save current as preset"),
        placeholder: t("Preset name..."),
        confirm: t("Save preset"),
        onSubmit: name => update([...presets, { name: name.trim().slice(0, 32), data: { ...currentData } }]),
    }); };

    return <ScrollView horizontal={true} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: "center" }}>
        {!presets.length && <Text variant="text-xs/medium" color="text-muted">{t("No saved presets")}</Text>}
        {presets.map((p, i) => <View key={`${i}-${p.name}`} style={[styles.pill, { paddingRight: 6 }]}>
            <Pressable onPress={() => onLoad({ ...p.data })} accessibilityHint={t("Click to load")} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Image source={findAssetId("BookmarkIcon")} style={{ width: 13, height: 13, tintColor: semanticColorOf("ICON_DEFAULT", "INTERACTIVE_ICON_DEFAULT") }} />
                <Text variant="text-xs/semibold" color="text-default">{p.name}</Text>
            </Pressable>
            <Pressable onPress={() => confirmAction(t("Delete preset"), t("Delete"), () => update(presets.filter((_, j) => j !== i), { allowEmpty: presets.length === 1 }), t("Cancel"))} accessibilityLabel={t("Delete preset")} hitSlop={8} style={{ paddingHorizontal: 4 }}>
                <Text variant="text-xs/bold" color="text-muted">x</Text>
            </Pressable>
        </View>)}
        <Pill label={`+ ${t("Save preset")}`} active={false} onPress={savePreset} />
    </ScrollView>;
}

type Setter = <K extends keyof CustomProfileData>(key: K, val: CustomProfileData[K]) => void;

/**
 * The order the row draws his badges in. Discord's panel gates reordering behind Nitro, so the plugin offers its own:
 * the order is kept per account and the row follows it.
 */


type BadgeData = Pick<CustomProfileData, "badgeFlags" | "nitroLevel" | "boostMonths" | "customBadgeIds" | "tieredBadges" | "oldName">;

// Drawn again only when the badges change, not on every letter typed elsewhere in the editor
const BadgePicker = remember(function BadgePicker({ set, ...data }: BadgeData & { set: Setter; }) {
    const selected = data.badgeFlags ?? 0;
    const nitroType = data.nitroLevel ?? -1;
    const boostLevel = data.boostMonths ?? -1;
    const customIds = data.customBadgeIds ?? [];
    const tiered = data.tieredBadges ?? {};
    const hasOldName = customIds.includes("oldname");
    // Discord shows one Gifting tier at a time, so the tiers are a single choice
    const giftId = customIds.find(x => GIFT_IDS.includes(x));
    const toggleSpecial = (id: string) => set("customBadgeIds", customIds.includes(id) ? customIds.filter(x => x !== id) : [...customIds, id]);
    const styles = useStyles();

    return <Stack spacing={10}>
        <SectionLabel>{t("Badges")}</SectionLabel>
        <View style={styles.wrap}>
            {BADGES.map(b => <Pill key={b.flag} label={t(b.label)} icon={b.icon} active={!!(selected & b.flag)} onPress={() => set("badgeFlags", selected ^ b.flag)} />)}
        </View>

        <SectionLabel>{t("Evolving Nitro Badge")}</SectionLabel>
        <View style={styles.wrap}>
            <Pill label={t("None")} active={nitroType === -1} onPress={() => set("nitroLevel", -1)} />
            {NITRO_LEVELS.map((n, i) => <Pill key={i} label={t(n.label)} icon={n.icon} active={nitroType === i} onPress={() => {
                set("nitroLevel", i);
                if (i >= 1) set("nitro", true);
            }} />)}
        </View>

        <SectionLabel>{t("Special Badges")}</SectionLabel>
        <View style={styles.wrap}>
            <Pill label={t("Old username")} icon={OLD_NAME_BADGE_ICON} active={hasOldName} onPress={() => toggleSpecial("oldname")} />
            {(["quest", "meadow", "orbs"] as const).map(id => <Pill key={id} label={t(SPECIAL_BADGES[id].label)} icon={SPECIAL_BADGES[id].icon} active={customIds.includes(id)} onPress={() => toggleSpecial(id)} />)}
        </View>
        {hasOldName && <TextInput
            label={t("Old username displayed in tooltip")}
            description={t("Ex : Triggerr#5954 — will appear as \"Old username: Triggerr#5954\" when hovering the badge.")}
            value={data.oldName ?? ""}
            placeholder={t("OldUser#0000")}
            autoCapitalize="none"
            onChange={(v: string) => set("oldName", v)}
        />}

        <SectionLabel>{t("Gifting")}</SectionLabel>
        <View style={styles.wrap}>
            <Pill label={t("None")} active={!giftId} onPress={() => set("customBadgeIds", customIds.filter(x => !GIFT_IDS.includes(x)))} />
            {GIFT_IDS.map((id, i) => <Pill key={id} label={t(GIFT_TIER_NAMES[i])} icon={SPECIAL_BADGES[id].icon} active={giftId === id} onPress={() => set("customBadgeIds", [...customIds.filter(x => !GIFT_IDS.includes(x)), id])} />)}
        </View>

        <SectionLabel>{t("Boost Badge (Server Booster)")}</SectionLabel>
        <View style={styles.wrap}>
            <Pill label={t("None")} active={boostLevel === -1} onPress={() => set("boostMonths", -1)} />
            {BOOST_LABELS.map((label, i) => <Pill key={i} label={t(label)} icon={BOOST_ICONS[i]} active={boostLevel === i} onPress={() => set("boostMonths", i)} />)}
        </View>

        <VoidPicker tiered={tiered} set={set} />

        {TIERED_BADGES.map(type => {
            const current = tiered[type.key] ?? -1;
            const pick = (tier: number) => {
                const next = { ...tiered };
                if (tier < 0) delete next[type.key];
                else next[type.key] = tier;
                set("tieredBadges", next);
            };
            return <Stack key={type.key} spacing={10}>
                <SectionLabel>{t(type.label)}</SectionLabel>
                <View style={styles.wrap}>
                    <Pill label={t("None")} active={current === -1} onPress={() => pick(-1)} />
                    {type.tiers.map((tier, i) => <Pill key={i} label={t(tier.label)} icon={tier.icon} active={current === i} onPress={() => pick(i)} />)}
                </View>
            </Stack>;
        })}
    </Stack>;
});

// The Void badge of the Orbs line: its pictures live in Discord's directory, which is not always ready when this screen
// draws, so it keeps asking for a moment instead of showing a row of blank pills
const VoidPicker = remember(function VoidPicker({ tiered, set }: { tiered: Record<string, number>; set: Setter; }) {
    const styles = useStyles();
    const [icons, setIcons] = useState<Record<string, string>>(() => directoryTierIcons("The Void"));
    useEffect(() => {
        if (Object.keys(icons).length) return;
        let tries = 0;
        const timer = setInterval(() => {
            const next = directoryTierIcons("The Void");
            tries++;
            if (Object.keys(next).length) {
                setIcons(next);
                clearInterval(timer);
            } else if (tries >= 40) {
                clearInterval(timer);
            }
        }, 700);
        return () => clearInterval(timer);
    }, [icons]);

    const current = tiered["the_void"] ?? -1;
    const pick = (tier: number) => {
        const next = { ...tiered };
        if (tier < 0) delete next["the_void"];
        else next["the_void"] = tier;
        set("tieredBadges", next);
    };
    return <Stack spacing={10}>
        <SectionLabel>{t("The Void")}</SectionLabel>
        <View style={styles.wrap}>
            <Pill label={t("None")} active={current === -1} onPress={() => pick(-1)} />
            {VOID_TIERS.map((name, i) => <Pill key={name} label={t(name)} icon={icons[name.toLowerCase()]} active={current === i} onPress={() => pick(i)} />)}
        </View>
    </Stack>;
});

/** One of the shop's products, as Endcord PC lists them */
interface ShopCollectible {
    skuId: string;
    name: string;
    item: any;
}

type ShopLists = Record<number, ShopCollectible[]>;
const EMPTY_SHOP: ShopLists = { 0: [], 1: [], 2: [], 3: [] };

/** Whatever the shop's answer holds that is one product: its skuId and the single item it is sold as */
function productsIn(raw: any): ShopCollectible[] {
    const root = raw?.body ?? raw;
    const categories = Array.isArray(root?.categories) ? root.categories : Array.isArray(root) ? root : [];
    const found: ShopCollectible[] = [];
    const seen = new Set<string>();
    for (const category of categories) {
        const products = Array.isArray(category?.products) ? category.products
            : Array.isArray(category?.skus) ? category.skus
                : Array.isArray(category?.items) ? category.items : [];
        for (const product of products) {
            const skuId = typeof product?.sku_id === "string" ? product.sku_id
                : typeof product?.skuId === "string" ? product.skuId
                    : typeof product?.id === "string" ? product.id : undefined;
            const items: any[] = Array.isArray(product?.items) ? product.items : [];
            // A bundle holds several items, and each of those is also sold on its own
            const item = items.length === 1 ? items[0] : items.find(one => one && typeof one.type === "number");
            if (!skuId || !item || seen.has(skuId)) continue;
            seen.add(skuId);
            found.push({ skuId, name: typeof product?.name === "string" ? product.name : skuId, item });
        }
    }
    return found;
}

/**
 * Every product anywhere in an answer, whatever it is wrapped in: the shop's answer on one build is a list of
 * categories, on another it sits under body, data or products. A product is an object with a skuId and items, and an
 * item is what says which section it belongs to.
 */
function productsAnywhere(raw: any): ShopCollectible[] {
    const found: ShopCollectible[] = [];
    const seen = new Set<string>();
    const skuOf = (value: any): string | undefined => {
        const id = value?.sku_id ?? value?.skuId;
        return typeof id === "string" && id ? id : undefined;
    };
    const keep = (skuId: string, name: any, item: any) => {
        if (!skuId || seen.has(skuId) || !item || typeof item.type !== "number") return;
        seen.add(skuId);
        found.push({ skuId, name: typeof name === "string" ? name : skuId, item });
    };
    let visited = 0;
    const walk = (value: any, depth: number) => {
        // Arrays are containers, not a level: an answer wrapped twice still holds its products at the same depth
        if (!value || typeof value !== "object" || depth > 12 || found.length >= 800 || visited++ > 40000) return;
        if (Array.isArray(value)) {
            for (const entry of value) walk(entry, depth);
            return;
        }
        const skuId = skuOf(value);
        const items: any[] = Array.isArray(value.items) ? value.items : [];
        if (skuId && items.length) {
            // A bundle holds several items; each of those is also sold on its own
            const item = items.length === 1 ? items[0] : items.find((one: any) => one && typeof one.type === "number");
            keep(skuId, value.name, item);
        } else if (skuId && typeof value.type === "number") {
            // The item itself, with its product's name on it
            keep(skuId, value.name, value);
        }
        for (const key of Object.keys(value)) walk(value[key], depth + 1);
    };
    walk(raw, 0);
    return found;
}

/** What the shop screen has already fetched, when it has been opened on this run */
function productsFromStore(): ShopCollectible[] {
    try {
        const store = getStore("CollectiblesCategoryStore");
        const products = store?.products;
        const all: any[] = products instanceof Map ? [...products.values()] : Object.values(products ?? {});
        if (!all.length) {
            // A build that keeps categories instead of a flat map of products
            const walked = productsAnywhere(store?.categories ?? store);
            if (walked.length) return walked;
        }
        const found: ShopCollectible[] = [];
        const seen = new Set<string>();
        for (const product of all) {
            const items: any[] = Array.isArray(product?.items) ? product.items : [];
            const item = items.length === 1 ? items[0] : items.find(one => one && typeof one.type === "number");
            const skuId = typeof product?.skuId === "string" ? product.skuId : undefined;
            if (!skuId || !item || seen.has(skuId)) continue;
            seen.add(skuId);
            found.push({ skuId, name: typeof product.name === "string" ? product.name : skuId, item });
        }
        return found;
    } catch {
        return [];
    }
}

/**
 * What the shop answered, written into the log: its keys and what each one is, the keys of the first category and of
 * the first product's item, and the start of the answer itself. Written only when the answer held nothing this build
 * reads, so one log says what the parser has to be written against instead of another guess.
 */
function logShopAnswer(raw: any): void {
    const kind = (value: any) => {
        if (value === null) return "null";
        if (Array.isArray(value)) return `array(${value.length})`;
        if (typeof value === "object") return `object(${Object.keys(value).length})`;
        return typeof value;
    };
    const keysOf = (value: any) => value && typeof value === "object"
        ? Object.keys(value).slice(0, 16).map(key => `${key}: ${kind(value[key])}`).join(", ")
        : String(kind(value));
    try {
        log(`shop: answer keys ${keysOf(raw)}`);
        const root = raw?.body ?? raw;
        if (root && root !== raw) log(`shop: body keys ${keysOf(root)}`);
        const categories = Array.isArray(root?.categories) ? root.categories : Array.isArray(root) ? root : [];
        if (categories.length) {
            log(`shop: first category keys ${keysOf(categories[0])}`);
            const first = categories[0];
            const products = Array.isArray(first?.products) ? first.products : Array.isArray(first?.skus) ? first.skus : [];
            if (products.length) {
                log(`shop: first product keys ${keysOf(products[0])}`);
                const item = Array.isArray(products[0]?.items) ? products[0].items[0] : undefined;
                if (item) log(`shop: first item keys ${keysOf(item)}`);
            }
        }
        // The answer itself, kept small: one entry of each list stands in for the whole of it
        let sample = "";
        try {
            const shallow: any = Array.isArray(root) ? [root[0]] : {};
            if (root && typeof root === "object" && !Array.isArray(root)) {
                for (const key of Object.keys(root).slice(0, 16)) {
                    const value = root[key];
                    shallow[key] = Array.isArray(value) ? value.slice(0, 1) : value;
                }
            }
            sample = JSON.stringify(shallow).slice(0, 400);
        } catch {
            sample = String(root).slice(0, 400);
        }
        log(`shop: answer starts ${sample}`);
    } catch (error) {
        noteError("shop: describe answer", error);
    }
}

// Discord draws a decoration, profile effect, frame or nameplate only when its skuId is a shop product it can look up,
// so the choices come from its own shop catalog, as on Endcord PC: every one it sells, always current, in the user's
// language, with previews. The shop is read through its own fetch, not through the shop screen's store: a build where
// that store cannot be found by name would otherwise offer only what this plugin was written with.
// The catalogue read once stays read: a shop that is asked again on every open is a shop that starts refusing. It is
// kept for the run, and a read that fails falls back to it rather than to an empty grid.
let shopCatalogue: { at: number; products: ShopCollectible[]; } | null = null;
let shopInFlight: Promise<ShopCollectible[]> | null = null;
const SHOP_TTL = 6 * 60 * 60 * 1000;
const SHOP_TIMEOUT = 20000;

function readShop(): Promise<ShopCollectible[]> {
    if (shopInFlight) return shopInFlight;
    const holder = findByProps("fetchCollectiblesCategories");
    const fetchCategories = holder?.fetchCollectiblesCategories;
    if (typeof fetchCategories !== "function") return Promise.reject(new Error("this build has no fetchCollectiblesCategories"));
    const run = async () => {
        const attempts: any[] = [{}, { variantsReturnStyle: 1, includeBundles: true }, { includeBundles: true }];
        let raw: any;
        let lastError: unknown;
        // The first open of the editor is often the first call this build has made: a failure there is retried here
        // rather than left for him to close and reopen the screen.
        for (let round = 0; round < 3 && raw === undefined; round++) {
            for (const options of attempts) {
                try {
                    // Called on its own module: a method taken off a store and called bare loses `this` and throws
                    raw = await Promise.race([
                        fetchCategories.call(holder, options),
                        new Promise((_, reject) => setTimeout(() => reject(new Error(`no answer within ${SHOP_TIMEOUT / 1000} seconds`)), SHOP_TIMEOUT)),
                    ]);
                    break;
                } catch (error) {
                    lastError = error;
                    lastError = error;
                }
            }
            if (raw === undefined && round < 2) {
                await new Promise(resolve => setTimeout(resolve, 1500));
            }
        }
        if (raw === undefined) throw lastError ?? new Error("the shop did not answer");
        // The answer's own shape first, then anything in it that looks like a product
        const direct = productsIn(raw);
        const found = direct.length ? direct : productsAnywhere(raw);
        if (!found.length) {
            log("shop: the answer held no products this build reads");
            logShopAnswer(raw);
            throw new Error("the answer held no products this build reads");
        }
        return found;
    };
    shopInFlight = run().finally(() => {
        shopInFlight = null;
    });
    return shopInFlight;
}

/** Whether the shop should be read again: only while it has failed and the grid is still empty */
// An answer with no products is as useless as a failed one, so both are retried
export const shouldRetryShop = (_failed: boolean, products: number): boolean => products === 0;

let shopSaid = false;

function useShopCollectibles() {
    const cached = shopCatalogue;
    const [products, setProducts] = useState<ShopCollectible[]>(cached?.products ?? []);
    const [loading, setLoading] = useState(!cached);
    const [failed, setFailed] = useState(false);
    const [stale, setStale] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let alive = true;
        const known = shopCatalogue;
        // Read once and kept: only an explicit retry, or an older copy, goes back to the shop
        if (attempt === 0 && known && Date.now() - known.at < SHOP_TTL) {
            setProducts(known.products);
            setLoading(false);
            return;
        }
        const fromStore = productsFromStore();
        // A store that has only just been filled holds a handful: that is not the catalogue, and taking it stopped the
        // read for good with two products in the grid
        if (fromStore.length >= 20) {
            shopCatalogue = { at: Date.now(), products: fromStore };
            setProducts(fromStore);
            setLoading(false);
            return;
        }
        setLoading(true);
        setFailed(false);
        readShop()
            .then(found => {
                if (!alive) return;
                shopCatalogue = { at: Date.now(), products: found };
                setProducts(found);
                setStale(false);
                setFailed(false);
            })
            .catch(error => {
                if (!alive) return;
                noteError("shop: fetch", error);
                // The last catalogue read is better than an empty grid
                if (shopCatalogue?.products.length) {
                    setProducts(shopCatalogue.products);
                    setStale(true);
                } else {
                    setFailed(true);
                }
            })
            .finally(() => {
                if (alive) setLoading(false);
            });
        return () => {
            alive = false;
        };
    }, [attempt]);

    // On this phone the shop answers minutes after the app starts, so a failed read keeps trying on its own and the
    // grid fills the moment it answers: no closing and reopening the screen.
    useEffect(() => {
        // Nothing to retry once the grid has products, and nothing to retry forever after a success
        // Bounded: twelve tries over a minute, then the grid stays as it is until the screen is opened again
        if (!shouldRetryShop(failed, products.length) || attempt >= 12) return;
        const timer = setTimeout(() => setAttempt(a => a + 1), 5000);
        return () => clearTimeout(timer);
    }, [failed, attempt, products.length, loading]);

    const byType = useMemo(() => {
        const lists: ShopLists = { 0: [], 1: [], 2: [], 3: [] };
        for (const product of products) {
            const type = product.item?.type;
            if (!Object.prototype.hasOwnProperty.call(lists, type)) continue;
            lists[type].push(product);
        }
        return lists;
    }, [products]);

    useEffect(() => {
        if (loading) return;
        // Always written, zeros included: an empty answer and a parser that dropped everything read differently
        log(`shop: ${products.length} products${stale ? ", from the last read" : ""}`);
    }, [products, loading, failed, stale]);

    return { byType, loading, failed, stale, total: products.length, retry: () => setAttempt(n => n + 1) };
}

interface GridItem {
    id: string;
    name: string;
    thumbnail?: string;
    /** Shown when the thumbnail doesn't load */
    fallback?: string;
    /** A frame is one picture per layer, drawn back to front over the same tile */
    layers?: string[];
}

const GRID_GAP = 6;

const GridTile = remember(function GridTile({ item, size, active, fit, named, onPick }: {
    item: GridItem;
    size: { width: number; height: number; };
    active: boolean;
    fit: "cover" | "contain";
    named: boolean;
    onPick: (id: string) => void;
}) {
    const styles = useStyles();
    // The thumbnail, then the fallback, then the name alone, like Endcord PC's shop images
    const [failed, setFailed] = useState(0);
    const uri = failed === 0 ? item.thumbnail : failed === 1 ? item.fallback : undefined;
    // A frame's layers are stacked in the order the product gives them: back first, front last, each one its own picture
    const layers = item.layers?.length ? item.layers : null;
    return <Pressable
        accessibilityLabel={item.name}
        accessibilityState={{ selected: active }}
        onPress={() => onPick(item.id)}
        style={[styles.tile, size, styles.effectTile, active && styles.pillOn]}
    >
        {layers
            ? layers.map((layer, index) => (
                <Image
                    key={`${item.id}-layer-${index}`}
                    source={{ uri: layer }}
                    style={[styles.effectImage, { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }]}
                    resizeMode="contain"
                    resizeMethod="resize"
                />
            ))
            : null}
        {!layers && uri ? <Image source={{ uri }} style={styles.effectImage} resizeMode={fit} resizeMethod="resize" onError={() => setFailed(f => f === 0 && item.fallback ? 1 : 2)} /> : null}
        {/* Endcord PC names the item when the pointer rests on it; a touch screen has no pointer */}
        {(named || !uri) && <PlainText numberOfLines={2} style={styles.effectName}>{item.name}</PlainText>}
    </Pressable>;
});

// The shop has hundreds of items: a list that only draws the rows on screen, in a box like Endcord PC's
// A section shows this many at a time; the search above it is how the rest of the shop is reached
const SHOWN = 10;

// The shop has hundreds of items, so a section draws the first of them and says how many there are. The width comes
// from the window rather than from a layout pass: a grid that waits for one draws nothing on a build where it never
// arrives, which is what an empty section with only "None" in it looks like.
const ShopGrid = remember(function ShopGrid({ items, tile, selected, fit, named, onPick }: {
    items: GridItem[];
    tile: { width: number; height: number; };
    selected?: string;
    fit: "cover" | "contain";
    named: boolean;
    onPick: (id: string) => void;
}) {
    const { width, fontScale } = useWindowDimensions();
    const available = Math.max(1, layoutWidth(width, fontScale) - 24);
    const columns = Math.max(1, Math.floor((available + GRID_GAP) / (tile.width + GRID_GAP)));
    // The row's leftover width goes to the tiles, so the grid fills the box edge to edge
    const tileWidth = Math.max(1, (available - GRID_GAP * (columns - 1)) / columns);
    const size = useMemo(() => ({ width: tileWidth, height: tileWidth * tile.height / tile.width }), [tileWidth, tile.width, tile.height]);
    if (!items.length) return null;
    return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP }}>
        {items.map(item => <GridTile key={item.id} item={item} size={size} active={selected === item.id} fit={fit} named={named} onPick={onPick} />)}
    </View>;
});

const EFFECT_TILE = { width: 64, height: 86 };
// Profile effects are drawn for a 450×880 profile; asking for that shape keeps the proxy from stretching them. The
// tiles grow a little to fill the row, hence the room above their nominal width.
const EFFECT_ASPECT = 880 / 450;
const DECORATION_TILE = { width: 52, height: 52 };
// Nameplates are wide, like the member list rows they sit behind
const NAMEPLATE_TILE = { width: 150, height: 44 };
/**
 * The thumbnail sizes are asked of the device the first time a thumbnail is needed, not when the plugin is loaded: the
 * pixel ratio comes from a native module, and a plugin is loaded while the app is still starting, before the modules
 * that answer for it are up. Asking then takes the whole app down instead of drawing a picture.
 */
let thumbs: { effectWidth: number; decoration: number; nameplate: { width: number; height: number; }; frame: { width: number; height: number; }; } | null = null;
function thumbSizes() {
    if (thumbs) return thumbs;
    const size = (value: number) => {
        try {
            return PixelRatio.getPixelSizeForLayoutSize(value);
        } catch {
            // The device will not say; three times the layout size is close enough for a thumbnail.
            return Math.round(value * 3);
        }
    };
    thumbs = {
        effectWidth: size(EFFECT_TILE.width + GRID_GAP),
        decoration: size(DECORATION_TILE.width + GRID_GAP),
        nameplate: { width: size(NAMEPLATE_TILE.width * 1.3), height: size(NAMEPLATE_TILE.height * 1.3) },
        frame: {
            width: size(EFFECT_TILE.width + GRID_GAP),
            height: size((EFFECT_TILE.width + GRID_GAP) * EFFECT_TILE.height / EFFECT_TILE.width),
        },
    };
    return thumbs;
}

/** A picker of shop items, with None first, as on Endcord PC */
function ShopSection({ label, items, tile, selected, fit, named, onPick, onNone, loading }: {
    label: string;
    items: GridItem[];
    loading?: boolean;
    tile: { width: number; height: number; };
    selected?: string;
    fit: "cover" | "contain";
    named: boolean;
    onPick: (id: string) => void;
    onNone: () => void;
}) {
    const styles = useStyles();
    // A shop section holds hundreds: a search above it, then the first ten matches, is how one is found
    const [query, setQuery] = useState("");
    // His own item first, always: the tile he is wearing is moved to the front of its section, so a shop of hundreds
    // does not have to be searched for the one thing he already has. There is no switch and no stored preference.
    const ordered = useMemo(() => {
        if (!selected) return items;
        const at = items.findIndex(item => item.id === selected);
        if (at <= 0) return items;
        return [items[at], ...items.slice(0, at), ...items.slice(at + 1)];
    }, [items, selected]);
    const matches = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return ordered;
        return items.filter(item => {
            const name = item.name.toLowerCase();
            if (name.includes(needle)) return true;
            // The same letters in the name, in order: typing "drag" still finds "Dragon"
            let at = 0;
            for (const letter of needle) {
                at = name.indexOf(letter, at);
                if (at === -1) return false;
                at++;
            }
            return true;
        });
    }, [ordered, query]);
    const [visible, setVisible] = useState(SHOWN);
    // A search starts again from the first ten
    useEffect(() => setVisible(SHOWN), [query, items.length]);
    const shown = matches.slice(0, visible);
    return <Stack spacing={10}>
        <SectionLabel>{`${label} (${items.length})`}</SectionLabel>
        <TextInput value={query} placeholder={t("Search")} onChange={setQuery} isClearable={true} />
        <View style={styles.wrap}>
            <Pill label={t("None")} active={!selected} onPress={onNone} />
        </View>
        {shown.length
            ? <ShopGrid items={shown} tile={tile} selected={selected} fit={fit} named={named} onPick={onPick} />
            : <Text variant="text-xs/medium" color="text-muted">{
                items.length ? t("Nothing matches that name.")
                    : loading ? t("Reading the Discord shop…")
                        : t("Nothing here yet.")
            }</Text>}
        {matches.length > shown.length
            ? <Text variant="text-xs/medium" color="text-muted">{`${shown.length} ${t("of")} ${matches.length}`}</Text>
            : null}
        {matches.length > SHOWN
            ? <View style={styles.wrap}>
                {matches.length > shown.length
                    ? <Pill label={t("Show more")} active={false} onPress={() => setVisible(v => v + SHOWN)} />
                    : null}
                <Pressable
                    disabled={visible <= SHOWN}
                    onPress={() => setVisible(v => Math.max(SHOWN, v - SHOWN))}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: visible <= SHOWN }}
                    style={[styles.pill, visible <= SHOWN && { opacity: 0.4 }]}
                >
                    <PlainText style={styles.pillLabel}>{t("Show less")}</PlainText>
                </Pressable>
            </View>
            : null}
    </Stack>;
}

const DecorationPicker = remember(function DecorationPicker({ selected, shop, set, loading }: { selected?: string; shop: ShopCollectible[]; set: Setter; loading?: boolean; }) {
    // The shop's decorations, then the ones it no longer sells that Endcord still knows, as on Endcord PC
    const items = useMemo(() => {
        const seen = new Set<string>();
        return [...shop.map(dec => ({ id: dec.skuId, label: dec.name, item: dec.item })), ...AVATAR_DECORATIONS]
            .filter(dec => !seen.has(dec.id) && !!seen.add(dec.id))
            .map(dec => {
                const item = (dec as any).item;
                if (item) sayFields("decoration", item);
                // The one address form the cdn answers for a decoration, built from the item's own asset
                const asset = (item?.asset as string | undefined) ?? ((dec as any).asset as string | undefined);
                return { id: dec.id, name: dec.label, asset: item?.asset as string | undefined, thumbnail: asset ? getDecorationUrl(asset, true, 64) : undefined, fallback: asset ? getDecorationPngUrl(asset) : undefined };
            });
    }, [shop]);
    // The sku is what the record names, and the asset is what Discord draws the picture from: both are kept, because
    // Discord looks the decoration up by sku and builds its image from the asset.
    const pick = useCallback((id: string) => attempt("pick decoration", () => {
        const off = selected === id;
        const asset = items.find(item => item.id === id)?.asset;
        set("decorationAsset", off ? undefined : id);
        set("decorationAssetHash", off ? undefined : (asset ?? id));
    }), [selected, set, items]);
    return <ShopSection loading={loading} label={t("Avatar decoration")} items={items} tile={DECORATION_TILE} selected={selected} fit="contain" named={false}
        onPick={pick} onNone={() => { set("decorationAsset", undefined); set("decorationAssetHash", undefined); }} />;
});

const EffectPicker = remember(function EffectPicker({ selected, shop, set, loading }: { selected?: string; shop: ShopCollectible[]; set: Setter; loading?: boolean; }) {
    const items = useMemo(() => shop.map(({ skuId, name, item }) => {
        // The shop's preview, like Endcord PC, but shrunk to the tile: the originals are over a megabyte each, and the
        // list shows dozens at once
        const preview = item.thumbnailPreviewSrc ?? item.staticFrameSrc ?? item.reducedMotionSrc;
        return { id: skuId, name, thumbnail: typeof preview === "string" ? shopThumbnail(preview, thumbSizes().effectWidth, thumbSizes().effectWidth * EFFECT_ASPECT) : undefined };
    }), [shop]);
    const pick = useCallback((id: string) => attempt("pick effect", () => set("profileEffectId", selected === id ? undefined : id)), [selected, set]);
    return <ShopSection loading={loading} label={t("Profile Effect")} items={items} tile={EFFECT_TILE} selected={selected} fit="cover" named={true}
        onPick={pick} onNone={() => set("profileEffectId", undefined)} />;
});

// A profile frame has no single picture in the shop: Discord draws it from layers around the profile card, each its
// own image. As on Endcord PC, the tile shows the one layer that says the most about the frame: the ornament on top,
// else whatever comes first
function frameThumbnail(frame: ShopCollectible): string | undefined {
    const layers: any[] = Array.isArray(frame.item?.layers) ? frame.item.layers.filter((layer: any) => layer?.id) : [];
    const placed = (anchor: string) => layers.find(layer => layer.type === "staple" && layer.anchor === anchor);
    const layer = placed("top") ?? placed("bottom") ?? layers.find(l => l.type === "staple") ?? layers[0];
    return layer ? `https://cdn.discordapp.com/media/v1/collectibles-shop/${frame.skuId}/${layer.id}/static` : undefined;
}

/** The fields a shop item actually carries, said once per section, so a form can be tested against a real one */
const fieldsSaid = new Set<string>();
function sayFields(where: string, item: any): void {
    if (fieldsSaid.has(where)) return;
    fieldsSaid.add(where);
    try {
        const keys = item && typeof item === "object" ? Object.keys(item) : [];
        const shaped = keys.filter(key => {
            const value = (item as any)[key];
            return typeof value === "string" && (value.startsWith("http") || value.startsWith("/"));
        });
        log(`shop fields: ${where} keys ${keys.slice(0, 24).join(",")}; address-shaped ${shaped.map(key => `${key}=${String((item as any)[key]).slice(0, 60)}`).join(" | ") || "none"}`);
        // A frame carries layers and nothing else that names a picture: what one layer holds decides the next round
        const layers = (item as any)?.layers;
        if (Array.isArray(layers) && layers.length) {
            const first = layers[0] ?? {};
            log(`shop fields: ${where} layers ${layers.length}, first ${Object.keys(first).map(key => `${key}=${JSON.stringify(first[key]).slice(0, 60)}`).join(", ").slice(0, 300)}`);
        }
    } catch (error: any) {
        log(`shop fields: ${where} could not be read: ${String(error?.message ?? error).slice(0, 60)}`);
    }
}

const FramePicker = remember(function FramePicker({ selected, shop, set, loading }: { selected?: string; shop: ShopCollectible[]; set: Setter; loading?: boolean; }) {
    const items = useMemo(() => shop.map(frame => {
        if (frame?.item) sayFields("frame", frame.item);
        // A frame carries no asset: it is one picture per layer, each built from the product's sku and the layer's own id.
        // Back to front, because that is the order the client stacks them in.
        const raw: any[] = Array.isArray(frame.item?.layers) ? frame.item.layers.filter((layer: any) => layer?.id) : [];
        const rank = (layer: any) => (layer.order === "back" ? 0 : layer.order === "front" ? 2 : 1);
        const layers = [...raw].sort((a, b) => rank(a) - rank(b)).map((layer: any) => getFrameLayerUrl(frame.skuId, String(layer.id)));
        return { id: frame.skuId, name: frame.name, thumbnail: layers[0], layers };
    }), [shop]);
    const pick = useCallback((id: string) => attempt("pick frame", () => set("profileFrameId", selected === id ? undefined : id)), [selected, set]);
    return <ShopSection loading={loading} label={t("Profile frame")} items={items} tile={EFFECT_TILE} selected={selected} fit="contain" named={true}
        onPick={pick} onNone={() => set("profileFrameId", undefined)} />;
});

const NameplatePicker = remember(function NameplatePicker({ selected, shop, set, loading }: { selected?: string; shop: ShopCollectible[]; set: Setter; loading?: boolean; }) {
    const items = useMemo(() => shop.map(plate => {
        if (plate?.item) sayFields("nameplate", plate.item);
        // A nameplate carries an asset, but not on the decoration path: the client's own resolver is asked first, and
        // the decoration builder is only a fallback for a build where no resolver answers
        const asset = plate.item?.asset as string | undefined;
        // One picture per product, from the shop's own media path: a nameplate's asset is not on the decoration path
        return {
            id: plate.skuId,
            name: plate.name,
            thumbnail: getNameplateUrl(plate.skuId),
            fallback: asset ? getDecorationPngUrl(asset) : undefined,
        };
    }), [shop]);
    const pick = useCallback((id: string) => attempt("pick nameplate", () => {
        const plate = shop.find(p => p.skuId === id);
        // What Discord keeps on a user for their nameplate, as Endcord PC saves it
        set("nameplate", selected === id || !plate ? undefined : { skuId: plate.skuId, asset: plate.item.asset, label: plate.item.label, palette: plate.item.palette });
    }), [selected, shop, set]);
    return <ShopSection loading={loading} label={t("Nameplate")} items={items} tile={NAMEPLATE_TILE} selected={selected} fit="cover" named={true}
        onPick={pick} onNone={() => set("nameplate", undefined)} />;
});

const NAME_COLOR = 0x9ccbff;

/**
 * One style tile, drawn in the style it stands for: a font tile asks for that font's family by the name the client
 * gives it, and an effect tile carries that effect's own look (a neon glow, a gradient between the two colours, a
 * solid colour). A family the client does not have falls back to the default one rather than failing.
 */
/**
 * One pick applied to the current style. Only what the client can apply is kept: a font id it has no font for is a
 * blank card on its own screen. Kept as a plain function so a harness can check a pick without a screen.
 */
export function pickStyle(current: DisplayNameStyles, patch: Partial<DisplayNameStyles>): DisplayNameStyles {
    const next = { ...current, ...patch };
    const clean: DisplayNameStyles = { ...next, colors: next.colors.filter((color): color is number => typeof color === "number") };
    if (!knownStyle("font", next.fontId)) delete clean.fontId;
    if (!knownStyle("effect", next.effectId)) delete clean.effectId;
    return clean;
}

/**
 * How a styled name is drawn, for the preview and for the cards alike: the font by family, the colour, and the effect
 * as the closest a plain text can come to it. One function, so what the preview shows is what a card shows.
 */
function styleText({ font, effect, color, color2 }: { font?: string; effect?: string; color?: string; color2?: string; }): any {
    // The same function the name on screen is drawn with, so the preview cannot drift from what he gets
    return { fontSize: 22, ...nameTextStyle({ font, effect, color, color2 }) };
}

/**
 * One name, drawn the one way it is ever drawn: the font and colour on a plain text, inside a box that lets nothing clip
 * it. The tiles and the preview both render THIS, with the same props, so the two cannot drift apart.
 *
 * The effect itself is not drawn here any more. Copies of the text laid behind the letters came out beside them on his
 * phone, and a text shadow is dropped by this screen's container, so until the client's own drawer is in place the sample
 * is plain text: no copies, no shadow, nothing that can look broken while that drawer is found.
 */
const StyledSample = remember(function StyledSample({ sample, font, effect, color, color2, size }: {
    sample: string; font?: string; effect?: string; color?: string; color2?: string; size?: number;
}) {
    const text = styleText({ font, effect: undefined, color, color2 });
    return <View style={{ overflow: "visible", padding: 6 }}>
        <PlainText style={[text, { fontSize: size ?? 20 }]}>{sample}</PlainText>
    </View>;
});

const StyleCard = remember(function StyleCard({ label, active, sample, color, color2, font, effect, onPress }: {
    label: string; active: boolean; sample: string; color?: string; color2?: string; font?: string; effect?: string; onPress: () => void;
}) {
    const styles = useStyles();
    // The sample is the name, drawn exactly as the name is drawn: the same function, the same colours, nothing of the
    // tile's own text style on top of it, and no clipping, so a glow or a hard edge is visible like it is on the profile
    return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.tile, STYLE_TILE, active && styles.pillOn, { overflow: "visible" }]}>
        <StyledSample sample={sample} font={font} effect={effect} color={color} color2={color2} size={20} />
        <PlainText style={[styles.pillLabel, { fontSize: 11, marginTop: 4, opacity: 0.85 }]} numberOfLines={1}>{label}</PlainText>
    </Pressable>;
});

/**
 * A boundary around the client's own name component: if it needs something a detached preview cannot give it, the
 * preview falls back to ours instead of taking the editor screen down with it.
 */
class NamePreviewBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: any) {
        noteError("name preview", error);
    }
    render() {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}

/**
 * The client's own drawing, cut down to the name. It draws an arrow beside the name that no prop of ours has turned off,
 * so the same component is drawn again with an empty name: whatever width that still has is what it draws beside a name,
 * and exactly that much is cut from the right. When the empty drawing is as wide as the real one there is nothing beside
 * the name, and nothing is cut at all - so a component that stops drawing the arrow is never cropped.
 */
const ClippedName = remember(function ClippedName({ element, beside }: { element: ReactNode; beside: ReactNode; }) {
    const [full, setFull] = useState(0);
    const [extra, setExtra] = useState(0);
    const cut = full > 0 && extra >= 6 && full > extra + 6 ? full - extra : undefined;
    return <View style={{ alignItems: "center", justifyContent: "center" }}>
        <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, opacity: 0 }} onLayout={event => setExtra(Math.round(event.nativeEvent.layout.width))}>{beside}</View>
        <View style={{ overflow: "hidden", width: cut }}>
            <View style={{ alignSelf: "flex-start" }} onLayout={event => setFull(Math.round(event.nativeEvent.layout.width))}>{element}</View>
        </View>
    </View>;
});

const STYLE_TILE = { width: 78, height: 64, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 4 };

// Not memoised: the preview and the tiles have to follow every change on the spot
export const NameStylePicker = function NameStylePicker({ value, previewName, set, colorsByEffect }: { value?: DisplayNameStyles; previewName: string; set: Setter; colorsByEffect?: Record<string, number[]>; }) {
    const styles = useStyles();
    // The four answers that name the client's own name drawer, written once when this page is first opened
    useEffect(() => { logNameDiagnostics(); }, []);
    // Discord's own fonts and effects, read from its enums so the two lists cannot drift apart from what it can apply
    const fonts = useMemo(nameFonts, []);
    const effects = useMemo(nameEffects, []);
    if (!fonts.length || !effects.length) return <Stack spacing={10}>
        <SectionLabel>{t("Display name style")}</SectionLabel>
        <Text variant="text-xs/medium" color="text-muted">{t("This version of Discord has no display name styles.")}</Text>
    </Stack>;

    // The picker keeps its own copy: the screen's data is written through `set`, and a preview that waited for that
    // write to come back never moved. Every pick updates this state first, so the preview follows the tap.
    const [local, setLocal] = useState<DisplayNameStyles | undefined>(value);
    const current: DisplayNameStyles = local ?? value ?? {
        fontId: fonts.find(font => font.name === "Default")?.id ?? fonts[0].id,
        effectId: effects.find(effect => effect.name === "Solid")?.id ?? effects[0].id,
        colors: [NAME_COLOR],
    };
    const update = (patch: Partial<DisplayNameStyles>) => {
        const clean = pickStyle(current, patch);
        setLocal(clean);
        set("displayNameStyles", clean);
    };
    // Each effect keeps the colours he picked for it: choosing an effect brings its colours back, and a colour he
    // changes is saved under that effect, so switching between effects never loses a colour
    const colorsFor = (effectId?: number) => colorsByEffect?.[String(effectId ?? "")] ?? undefined;
    const rememberColors = (colors: number[]) => {
        const key = String(current.effectId ?? "");
        set("displayNameColors", { ...(colorsByEffect ?? {}), [key]: colors });
    };
    const chooseEffect = (effectId: number) => {
        const saved = colorsFor(effectId);
        update(saved ? { effectId, colors: saved } : { effectId });
    };
    const first = current.colors[0] ?? NAME_COLOR;
    const second = current.colors[1];
    // The client's own name component reads the record by id, so the record carries the name he typed and the pick he is
    // making while this page is open, and lets go of both when it closes
    const pickedColours = (current.colors ?? []).join(",");
    useEffect(() => {
        setPreviewLook(previewName, { fontId: current.fontId, effectId: current.effectId, colors: current.colors });
        return () => setPreviewLook(undefined, undefined);
    }, [previewName, current.fontId, current.effectId, pickedColours]);
    const gradient = second != null;
    // Said once per render, so the log shows what the tiles were drawn with: the effect and the shadow it got
    log(`style tiles drawn: ${effects.map(effect => {
        const drawn = nameTextStyle({ effect: effect.name, color: toHex(first), color2: toHex(second ?? first) });
        return `${effect.name} r${drawn.textShadowRadius ?? 0}`;
    }).join(', ')}`);
    // The sample is drawn in the colour he picked, so the cards answer to his changes as he makes them
    const sample = (label: string) => label;

    // A capture can land while this screen is open - he opens a profile, comes back - so the preview redraws the moment
    // the client's own drawer is known instead of waiting for the next open
    const [, setNameDrawer] = useState(0);
    const previewStyleSaid = useRef(false);
    useEffect(() => onNameDrawerCaptured(() => setNameDrawer(n => n + 1)), []);
    // His typed name, drawn by the client's own name component with the style being edited, so the preview shows what
    // the app will actually draw. Our own drawing is only the fallback for a build with no such component.
    // The very same component a tile renders, with the same props: if a tile shows the effect, the preview does
    const previewProps = {
        font: fonts.find(font => font.id === current.fontId)?.name,
        effect: effects.find(effect => effect.id === current.effectId)?.name,
        color: toHex(first),
        color2: second != null ? toHex(second) : undefined,
    };
    if (!previewStyleSaid.current) {
        previewStyleSaid.current = true;
        log(`name preview style: ${JSON.stringify(previewProps)} resolved ${JSON.stringify(styleText(previewProps))}`);
    }
    const ownPreview = <View style={styles.namePreviewBox}>
        <StyledSample sample={previewName} {...previewProps} size={22} />
    </View>;
    // The client's own drawing, in the order that keeps a working effect: the display-name component first, since it wants
    // the record itself, then the username component that showed the effect, then our plain text. Each one is inside its own
    // boundary, so a component that throws hands over to the next instead of leaving the preview plain.
    const usernameDrawing = styledUsernameElement(current, previewName);
    const displayDrawing = styledDisplayNameElement(current, previewName);
    const usernamePreview = usernameDrawing
        ? <NamePreviewBoundary fallback={ownPreview}><ClippedName element={usernameDrawing} beside={styledUsernameElement(current, "")} /></NamePreviewBoundary>
        : ownPreview;
    const clientPreview = displayDrawing
        ? <NamePreviewBoundary fallback={usernamePreview}><ClippedName element={displayDrawing} beside={styledDisplayNameElement(current, "")} /></NamePreviewBoundary>
        : usernamePreview;
    return <Stack spacing={10}>
        <SectionLabel>{t("Display name style")}</SectionLabel>
        {clientPreview}
        <View style={styles.wrap}>
            <StyleCard label={t("None")} sample="Aa" active={!current} onPress={() => { setLocal(undefined); set("displayNameStyles", undefined); }} />
        </View>
        <SectionLabel>{t("Font")}</SectionLabel>
        <View style={styles.wrap}>
            {fonts.map(font => <StyleCard key={font.id} label={font.name} sample="Gg" font={font.name} active={current?.fontId === font.id} color={toHex(first)} color2={second != null ? toHex(second) : undefined} onPress={() => update({ fontId: font.id })} />)}
        </View>
        <SectionLabel>{t("Effect")}</SectionLabel>
        <View style={styles.wrap}>
            {effects.map(effect => <StyleCard key={effect.id} label={effect.name} sample="Gg" effect={effect.name} font={fonts.find(font => font.id === current.fontId)?.name} active={current?.effectId === effect.id} color={toHex(first)} color2={second != null ? toHex(second) : undefined} onPress={() => chooseEffect(effect.id)} />)}
        </View>
        <ColorField label={t("Color 1")} value={first} placeholder={toHex(NAME_COLOR)} onChange={v => {
            if (v == null) return;
            const colors = [v, ...current.colors.slice(1)];
            update({ colors });
            rememberColors(colors);
        }} />
        <ColorField label={t("Color 2")} value={second} placeholder={`${toHex(first)} (${t("optional")})`} onChange={v => {
            const colors = v != null ? [first, v] : [first];
            update({ colors });
            rememberColors(colors);
        }} />
    </Stack>;
};

function useAccounts(): any[] {
    return useMemo(() => {
        try {
            const users = getStore("MultiAccountStore")?.getUsers?.();
            if (Array.isArray(users) && users.length) return users;
        } catch (e) {
            console.error("[Custom Profile] CustomProfile couldn't list the accounts", e);
        }
        const me = getStore("UserStore")?.getCurrentUser?.();
        return me ? [me] : [];
    }, []);
}

const avatarOf = (user: any): string | undefined => {
    try {
        return findByProps("getUserAvatarURL")?.getUserAvatarURL?.(user, false, 64) ?? undefined;
    } catch {
        return undefined;
    }
};


const LAST_STAGE = 5;

let editorTraced = false;

export default function CustomProfileEditor({ onClose }: { onClose: () => void; }) {
    if (!editorTraced) {
        editorTraced = true;
    }
    const me = myId() ?? "";
    const accounts = useAccounts();
    const [accountId, setAccountId] = useState(me);
    const [data, setData] = useState<CustomProfileData>(() => accountData(me));
    // The fields he actually touched, so a save carries those and nothing else
    const touched = useRef<Set<string>>(new Set());
    // Loading a preset is the one thing that means "this whole profile, replace it"
    const replaceAll = useRef(false);
    const [saving, setSaving] = useState(false);
    // The page opens with what fits on the first screen; the rest of the form, the badges, the decorations and the
    // effects follow one at a time, so drawing their hundreds of buttons and images never holds the app up for long. As
    // transitions, React draws each in small slices and lets touches and typing go first.
    const [stage, setStage] = useState(0);
    useEffect(() => {
        if (stage >= LAST_STAGE) return;
        const timer = setTimeout(() => startTransition(() => setStage(s => s + 1)), stage ? 16 : 50);
        return () => clearTimeout(timer);
    }, [stage]);
    useEffect(() => {
        setData(accountData(accountId));
        touched.current.clear();
        replaceAll.current = false;
    }, [accountId]);
    // The account id can arrive after the screen has drawn: take it then, and load what is saved for it
    useEffect(() => {
        if (!accountId && me) setAccountId(me);
    }, [me, accountId]);

    const set: Setter = useCallback((key, val) => {
        try {
            // Empty is a value too: it means "remove this field", so it is recorded like any other
            touched.current.add(String(key));
            setData(d => ({ ...d, [key]: val }));
        } catch (error) {
            noteError(`tap set ${String(key)}`, error);
        }
    }, []);
    const account = accounts.find(a => a?.id === accountId);
    const accountAvatar = useMemo(() => account && avatarOf(account), [account]);
    const shop = useShopCollectibles();
    // The preview shows the name HE typed in this editor, not his account name: that is what he wants to judge the style
    // against. Only when those fields are empty does a plain default stand in.
    const typedName = (typeof data.globalName === "string" && data.globalName.trim()) || (typeof data.username === "string" && data.username.trim()) || "";
    const previewName = typedName || "Your name";
    const saidName = useRef(false);
    if (!saidName.current) {
        saidName.current = true;
        log(`name preview: showing ${previewName} from ${typedName ? "the name he typed" : "a default, the field is empty"}`);
    }

    const save = () => {
        try {
            setSaving(true);
            const id = accountId || me;
            if (!id) throw new Error("No account is logged in");
            // One save, traced: what the screen holds, what it writes, and what the document and the drawing side then
            // read back. A save that lands nowhere names its break in this one line.
            if (replaceAll.current) {
                const keys = Object.keys(data).filter(key => (data as any)[key] !== undefined);
                log(`save: preset replaces the record with ${keys.length} fields: ${keys.join(", ") || "none"} for ${id}`);
                replaceAccount(id, { ...data });
            } else {
                const patch: Record<string, any> = {};
                for (const key of touched.current) patch[key] = (data as any)[key];
                const keys = Object.keys(patch);
                log(`save: screen touched ${keys.length} fields: ${keys.join(", ") || "none"} for ${id}`);
                saveAccount(id, patch as CustomProfileData);
            }
            touched.current.clear();
            replaceAll.current = false;
            showToast(t("Profile Saved"), findAssetId("CheckmarkLargeIcon"));
            // Only the signed-in account can post its own profile; the others share theirs when they're signed in
            const mine = currentSharable();
            if (mine?.id === id) shareMyProfile(id, mine.data).catch(e => console.error("[Custom Profile] CustomProfile couldn't share the profile", e));
        } catch (e) {
            noteError("tap Save", e);
            toastError(e);
        } finally {
            setSaving(false);
            onClose();
        }
    };
    const reset = () => confirmAction(t("Reset this profile?"), t("Reset"), () => resetNow(), t("Cancel"));
    const resetNow = () => {
        try {
            const id = accountId || me;
            resetAccount(id);
            showToast(t("Profile Reset"), findAssetId("CheckmarkLargeIcon"));
            // Taken back from other Endcord users too
            if (id && id === myId()) shareMyProfile(id, null).catch(e => console.error("[Custom Profile] CustomProfile couldn't take the profile back", e));
        } catch (e) {
            noteError("tap Reset", e);
            toastError(e);
        } finally {
            onClose();
        }
    };
    const runRepair = () => {
        try {
            repair();
        } catch (e) {
            noteError("tap Repair", e);
            console.error("[Custom Profile] CustomProfile repair failed", e);
        }
        onClose();
    };

    return <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 16 }} keyboardShouldPersistTaps="handled">
            <Stack spacing={18}>
                {accounts.length > 1 && <Part name="account chooser"><TableRowGroup title={t("Select Account")}>
                    <TableRow
                        label={account?.globalName || account?.username || t("Select Account")}
                        icon={accountAvatar ? <Image source={{ uri: accountAvatar }} style={{ width: 24, height: 24, borderRadius: 12 }} /> : undefined}
                        arrow={true}
                        onPress={() => choose(t("Select Account"), accounts.map(a => ({ label: a.globalName || a.username, value: a.id })), setAccountId)}
                    />
                </TableRowGroup></Part>}

                <Part name="presets"><PresetsBar accountId={accountId} currentData={data} onLoad={preset => { replaceAll.current = true; setData(preset); }} /></Part>

                <Part name="name and picture">
                <TextInput label={t("Username")} value={data.username ?? ""} placeholder="my_username_00" autoCapitalize="none" autoCorrect={false} onChange={(v: string) => set("username", v)} />
                <TextInput label={t("Display name")} value={data.globalName ?? ""} placeholder={t("My Name")} onChange={(v: string) => set("globalName", v)} />
                <ImageField label={t("Profile picture")} value={data.avatar ?? ""} onChange={v => set("avatar", v)} isAvatar={true} />
                </Part>
                <Part name="nitro">
                <TableRowGroup title={t("Nitro")}>
                    <TableSwitchRow label={t("Simulate Nitro")} subLabel={t("Enables gradient profile color")} value={data.nitro ?? false} onValueChange={(v: boolean) => set("nitro", v)} />
                </TableRowGroup>
                </Part>
                {stage >= 1 && <Part name="details">
                    <ImageField label={t("Banner")} value={data.banner ?? ""} onChange={v => set("banner", v)} />
                    <Divider />
                    <TextInput label={t("Bio")} value={data.bio ?? ""} placeholder={t("My description...")} multiline={true} onChange={(v: string) => set("bio", v)} />
                    <TextInput label={t("Pronouns")} value={data.pronouns ?? ""} placeholder={t("he/him")} onChange={(v: string) => set("pronouns", v)} />
                    <Stack spacing={8}>
                        <SectionLabel>{t("Profile color (Nitro — gradient possible)")}</SectionLabel>
                        <ColorField label={t("Color 1")} value={data.accentColor} placeholder="#5865f2" onChange={v => set("accentColor", v)} />
                        <ColorField label={t("Color 2")} value={data.accentColor2} placeholder={`#eb459e (${t("optional")})`} onChange={v => set("accentColor2", v)} />
                    </Stack>
                    <DateField label={t("Account creation date")} value={data.createdAt ?? ""} onChange={v => set("createdAt", v)} />
                    <Divider />
                </Part>}
                {stage >= 2
                    ? <Part name="badges"><BadgePicker
                        badgeFlags={data.badgeFlags}
                        nitroLevel={data.nitroLevel}
                        boostMonths={data.boostMonths}
                        customBadgeIds={data.customBadgeIds}
                        tieredBadges={data.tieredBadges}
                        oldName={data.oldName}
                        set={set}
                    /></Part>
                    : <ActivityIndicator style={{ marginVertical: 24 }} />}
                {stage >= 2 && (data.nitroLevel ?? -1) >= 0 && <Part name="nitro date"><DateField label={t("Nitro date")} value={data.nitroSince ?? ""} onChange={v => set("nitroSince", v || undefined)} /></Part>}
                {stage >= 3 && <Part name="decorations">
                    <Divider />
                    {shop.loading && <Text variant="text-xs/medium" color="text-muted">{t("Reading the Discord shop…")}</Text>}
                    {shop.failed && <Stack spacing={8}>
                        <Text variant="text-xs/medium" color="text-muted">{t("The Discord shop did not answer, so these lists hold the items this plugin knows.")}</Text>
                        <View style={{ flexDirection: "row" }}>
                            <Pill label={t("Try again")} active={false} onPress={shop.retry} />
                        </View>
                    </Stack>}
                    {!shop.loading && !shop.failed && <Text variant="text-xs/medium" color="text-muted">{shop.stale ? `${t("From the last read")}: ${shop.total}` : `${t("From the Discord shop")}: ${shop.total}`}</Text>}
                    <DecorationPicker loading={shop.loading} selected={data.decorationAsset} shop={shop.byType[CollectibleType.AVATAR_DECORATION]} set={set} />
                </Part>}
                {stage >= 4 && <Part name="effects">
                    <Divider />
                    <EffectPicker loading={shop.loading} selected={data.profileEffectId} shop={shop.byType[CollectibleType.PROFILE_EFFECT]} set={set} />
                </Part>}
                {stage >= LAST_STAGE && <Part name="frames and names">
                    <Divider />
                    <FramePicker loading={shop.loading} selected={data.profileFrameId} shop={shop.byType[CollectibleType.PROFILE_FRAME]} set={set} />
                    <Divider />
                    <NameplatePicker loading={shop.loading} selected={data.nameplate?.skuId} shop={shop.byType[CollectibleType.NAMEPLATE]} set={set} />
                    <Divider />
                </Part>}

                <Part name="name style"><NameStylePicker value={data.displayNameStyles} previewName={previewName} set={set} colorsByEffect={data.displayNameColors} /></Part>

                <Part name="footer">
                    <Text variant="text-xs/medium" color="text-muted">{t("Visual and local modifications only — persistent between restarts.")}</Text>
                    <Text variant="text-xs/medium" color="text-muted">{t("Only you see the changes. Nothing is sent anywhere.")}</Text>
                    <JoinCard />
                </Part>
            </Stack>
        </ScrollView>
        <EditorFooter saving={saving} onCancel={onClose} onReset={reset} onRepair={runRepair} onSave={save} />
    </View>;
}

/** Below this much room, in density-independent pixels at the user's text size, the four buttons take two rows */
export const ONE_ROW_WIDTH = 560;

interface FooterProps {
    saving: boolean;
    onCancel: () => void;
    onReset: () => void;
    onRepair: () => void;
    onSave: () => void;
}

/**
 * The editor's buttons, along the bottom of the screen and above the navigation bar or home indicator, which would
 * otherwise cover them. On a phone Save gets a row of its own, as wide as the screen, so it's the easiest to reach and
 * its label never gets cut off; on a tablet all four share one row.
 */
export function EditorFooter({ saving, onCancel, onReset, onRepair, onSave }: FooterProps) {
    const styles = useStyles();
    const insets = useEdgeInsets();
    const { width, fontScale } = useWindowDimensions();
    const oneRow = layoutWidth(width - insets.left - insets.right, fontScale) >= ONE_ROW_WIDTH;
    const room = {
        paddingBottom: bottomBarPadding(insets, 10),
        paddingLeft: 12 + insets.left,
        paddingRight: 12 + insets.right,
    };

    const others = <>
        <Button size="md" variant="secondary" text={t("Cancel")} onPress={onCancel} grow={true} />
        <Button size="md" variant="destructive" text={t("Reset")} icon={findAssetId("TrashIcon")} onPress={onReset} grow={true} />
        <Button size="md" variant="secondary" text={t("Repair")} onPress={onRepair} grow={true} />
    </>;
    const saveButton = <Button size={oneRow ? "md" : "lg"} variant="primary" text={saving ? t("Saving...") : t("Save")} loading={saving} onPress={onSave} grow={true} />;

    return <View style={[styles.footer, room]}>
        {oneRow
            ? <View style={styles.footerRow}>{others}{saveButton}</View>
            : <>
                <View style={styles.footerRow}>{others}</View>
                <View style={styles.footerRow}>{saveButton}</View>
            </>}
    </View>;
}
