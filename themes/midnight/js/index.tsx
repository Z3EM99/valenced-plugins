// js/index.tsx
import { Tokens } from "@valenced/discord/common/tokens";
import { callNativeMethod, callNativeMethodSync } from "@valenced/modules/native";

// manifest.json
var manifest_default = {
  format: 1,
  id: "com.z3em99.midnight",
  name: "Midnight",
  description: "Midnight for Discord mobile: navy panels in any of fourteen colours, in true OLED black, or in the colour of your Appearance theme.",
  author: "Z3EM_EGY",
  icon: "MoonIcon",
  version: "1.0.0",
  dependencies: {
    "valenced.api": {
      version: ">=1 <2"
    },
    discord: {
      version: "*"
    },
    "valenced.api.themes": {
      version: ">=1.0.1 <2"
    },
    "valenced.settings.themes": {}
  },
  dist: {
    script: "index.js"
  }
};

// js/options.ts
import {
  existsSync,
  getConstants,
  readFileSync,
  writeFileSync
} from "@valenced/modules/native/fs";
var Colours = [
  {
    id: "blue",
    name: "Blue",
    detail: "The desktop theme's own colour. Default.",
    hue: 225,
    saturation: 1,
    mode: "dark"
  },
  { id: "indigo", name: "Indigo", hue: 258, saturation: 1, mode: "dark" },
  { id: "purple", name: "Purple", hue: 288, saturation: 0.95, mode: "dark" },
  { id: "lavender", name: "Lavender", hue: 272, saturation: 0.5, mode: "dark" },
  { id: "pink", name: "Pink", hue: 330, saturation: 0.9, mode: "dark" },
  { id: "red", name: "Red", hue: 5, saturation: 0.85, mode: "dark" },
  { id: "coral", name: "Coral", hue: 16, saturation: 0.85, mode: "dark" },
  { id: "orange", name: "Orange", hue: 30, saturation: 0.95, mode: "dark" },
  { id: "gold", name: "Gold", hue: 45, saturation: 0.85, mode: "dark" },
  { id: "lime", name: "Lime", hue: 100, saturation: 0.9, mode: "dark" },
  { id: "green", name: "Green", hue: 150, saturation: 0.9, mode: "dark" },
  { id: "mint", name: "Mint", hue: 168, saturation: 0.75, mode: "dark" },
  { id: "cyan", name: "Cyan", hue: 190, saturation: 0.95, mode: "dark" },
  {
    id: "silver",
    name: "Silver",
    detail: "Neutral grey: no hue, only light and shade.",
    hue: 220,
    saturation: 0,
    mode: "dark"
  },
  {
    id: "black",
    name: "OLED",
    detail: "Fully opaque true black, like a switched-off screen.",
    hue: 225,
    saturation: 0.5,
    mode: "solid"
  },
  {
    id: "appearance",
    name: "SET BY APPEARANCE THEME",
    detail: "Takes its colour from the theme set in Discord's Appearance settings.",
    hue: 225,
    saturation: 1,
    mode: "dark",
    fromAppearance: true
  }
];
var DefaultLook = { colour: "blue" };
var colourOf = (id) => Colours.find((colour) => colour.id === id) ?? Colours[0];
function file() {
  try {
    const { data } = getConstants();
    if (!data) return;
    return `${data.replace(/\/$/, "")}/midnight-options.json`;
  } catch {
    return;
  }
}
function readLook() {
  try {
    const path = file();
    if (!path || !existsSync(path)) return { ...DefaultLook };
    const saved = JSON.parse(readFileSync(path));
    return {
      colour: Colours.some((colour) => colour.id === saved.colour) ? saved.colour : DefaultLook.colour
    };
  } catch {
    return { ...DefaultLook };
  }
}
function writeLook(look2) {
  try {
    const path = file();
    if (!path) return false;
    writeFileSync(path, JSON.stringify(look2));
    return true;
  } catch {
    return false;
  }
}
var BrandRaws = [
  "BRAND_500",
  "BLURPLE_50",
  "BRAND_460",
  "BRAND_530",
  "BLURPLE_40",
  "PRIMARY_500"
];
function hslOf(hex) {
  const match = /^#?([0-9a-f]{6})/i.exec(hex.trim());
  if (!match) return;
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16 & 255) / 255;
  const g = (value >> 8 & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const saturation = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (!Number.isFinite(saturation)) return;
  const raw = max === r ? (g - b) / d % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = d === 0 ? 0 : (raw * 60 + 360) % 360;
  return { hue, saturation };
}
function appearanceColour(raw) {
  if (!raw) return;
  for (const key of BrandRaws) {
    const value = raw[key];
    const hsl2 = value ? hslOf(value) : void 0;
    if (hsl2)
      return { hue: hsl2.hue, saturation: Math.min(1, hsl2.saturation / 0.85) };
  }
  let best;
  for (const value of Object.values(raw)) {
    const hsl2 = hslOf(value);
    if (!hsl2) continue;
    if (!best || hsl2.saturation > best.saturation) best = hsl2;
  }
  return best && { hue: best.hue, saturation: Math.min(1, best.saturation / 0.85) };
}

// js/colour.ts
var clamp = (value, min, max) => Math.min(max, Math.max(min, value));
var part = (value) => Math.round(clamp(value, 0, 1) * 255).toString(16).padStart(2, "0");
function hsl(hue, saturation, lightness, alpha = 1) {
  const h = (hue % 360 + 360) % 360 / 60;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(h % 2 - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  const base2 = `#${part(r + m)}${part(g + m)}${part(b + m)}`;
  return alpha >= 1 ? base2 : `${base2}${part(alpha)}`;
}
function oklch(lightness, chroma, hue) {
  const h = hue * Math.PI / 180;
  const a = chroma * Math.cos(h);
  const b = chroma * Math.sin(h);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const toSrgb = (value) => {
    const v = clamp(value, 0, 1);
    return v <= 31308e-7 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  };
  const r = toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return `#${part(r)}${part(g)}${part(bl)}`;
}
function rolesFor(mode, hue, saturation) {
  const s = saturation <= 0.1 ? 0 : clamp(saturation, 0.15, 1);
  const light = mode === "light";
  const text1 = light ? hsl(hue, 15, 5) : hsl(hue - 10, 60 * s, 96);
  const text2 = light ? hsl(hue, 15, 10) : hsl(hue - 8, 50 * s, 80);
  const text3 = light ? hsl(hue, 15, 20) : hsl(hue - 7, 35 * s, 68);
  const text4 = light ? hsl(hue, 15, 40) : hsl(hue - 3, 30 * s, 48);
  const text5 = light ? hsl(hue, 20, 60) : hsl(hue, 30 * s, 32);
  const bg1 = light ? hsl(hue, 30, 81) : mode === "solid" ? hsl(hue, 26 * s, 11) : hsl(hue, 45 * s, 24);
  const bg2 = light ? hsl(hue, 30, 84) : mode === "solid" ? hsl(hue, 30 * s, 7) : hsl(hue, 48 * s, 19);
  const bg3 = light ? hsl(hue, 30, 87) : mode === "solid" ? hsl(hue, 24 * s, 4) : hsl(hue, 50 * s, 15);
  const bg4 = light ? hsl(hue, 30, 90) : mode === "solid" ? "#000000" : hsl(hue, 52 * s, 11);
  const floating = light ? hsl(hue, 30, 87) : mode === "solid" ? hsl(hue, 28 * s, 6) : hsl(hue, 52 * s, 13);
  const tint = light ? 50 : 65;
  const hover = light ? hsl(hue, 30, tint, 0.1) : hsl(hue, 70 * s, tint, 0.14);
  const active = light ? hsl(hue, 30, tint, 0.2) : hsl(hue, 70 * s, tint, 0.24);
  const active2 = light ? hsl(hue, 30, tint, 0.3) : hsl(hue, 70 * s, tint, 0.34);
  const accent1 = light ? oklch(0.48, 0.14 * s, hue + 28) : oklch(0.78, 0.15 * s, hue + 25);
  const accent2 = light ? oklch(0.47, 0.17 * s, hue + 30) : oklch(0.72, 0.19 * s, hue + 30);
  const accent3 = light ? oklch(0.44, 0.18 * s, hue + 33) : oklch(0.65, 0.22 * s, hue + 33);
  const accent4 = light ? oklch(0.41, 0.18 * s, hue + 35) : oklch(0.59, 0.22 * s, hue + 35);
  const accent5 = light ? oklch(0.38, 0.17 * s, hue + 37) : oklch(0.53, 0.21 * s, hue + 37);
  const statusLight = light ? -0.05 : 0;
  const red = oklch(0.7 + statusLight, 0.12, 0);
  const green = oklch(0.7 + statusLight, 0.11, 170);
  const yellow = oklch(0.75 + statusLight, 0.11, 90);
  const blue = oklch(0.7 + statusLight, 0.1, 215);
  const purple = oklch(0.7 + statusLight, 0.11, 310);
  return {
    text0: light ? text1 : bg4,
    text1,
    text2,
    text3,
    text4,
    text5,
    textMuted: light ? hsl(hue, 18, 42) : hsl(hue - 3, 30 * s, 56),
    bg1,
    bg2,
    bg3,
    bg4,
    floating,
    hover,
    active,
    active2,
    messageHover: light ? hover : hsl(220, 0, 0, 0.1),
    accent1,
    accent2,
    accent3,
    accent4,
    accent5,
    red,
    green,
    yellow,
    blue,
    purple,
    border: active,
    borderStrong: active2,
    buttonBorder: light ? "#0000001a" : "#ffffff1a",
    onAccent: light ? "#ffffff" : bg4
  };
}

// js/palette.ts
var rules = [
  // Artwork, gradients and Nitro colours stay Discord's.
  [
    /^(ILLO_|PREMIUM_|GUILD_BOOSTING_|BACKGROUND_TILE_|APPLICATION_SUBSCRIPTION_|GRADIENT_|MOBILE_SEARCHBAR_GRADIENT|BADGE_(EPIC|MYTHIC|RARE)|CHANGELOG_)/,
    null
  ],
  [/_(FOR_GRADIENTS|GRADIENT_[A-Z]+)/, null],
  [/^(ICON_OVERLAY_(DARK|LIGHT)|ICON_TRANSPARENT|OVERLAY_|TEXT_OVERLAY)/, null],
  [/^BACKGROUND_SCRIM(_LIGHTBOX)?$|SCRIM$|SCRIM_OPAQUE$/, null],
  // Toast panels are floating surfaces; their borders take the status colour below.
  [/^TOAST_[A-Z_]*BACKGROUND$/, "floating"],
  // Status and feedback, in Discord's own hues.
  [/_(CRITICAL|DANGER|ERROR|DISCONNECTED)/, "red"],
  [/_(POSITIVE|SUCCESS|CONNECTED)/, "green"],
  [/_(WARNING)/, "yellow"],
  [/^STATUS_(ONLINE|IDLE|DND|OFFLINE)$/, (r) => r.green],
  [/^ICON_STATUS_ONLINE$|^ICON_VOICE_CONNECTED$|^ICON_VOICE_SPEAKING$/, "green"],
  [/^ICON_STATUS_IDLE$/, "yellow"],
  [/^ICON_STATUS_DND$|^ICON_VOICE_MUTED$|^ICON_VOICE_DISCONNECTED$/, "red"],
  [/^ICON_STATUS_OFFLINE$/, "text4"],
  // Brand and links.
  [/^(TEXT|ICON|INTERACTIVE_TEXT)_(LINK|BRAND)/, "accent1"],
  [/^BACKGROUND_BRAND$|^ICON_BRAND$|^CONTROL_BRAND_FOREGROUND/, "accent2"],
  [/^BUTTON_OUTLINE_BRAND_/, "accent2"],
  // Base surfaces, deepest first.
  [/^(BACKGROUND_PRIMARY|BACKGROUND_BASE_LOWER|BACKGROUND_MOBILE_PRIMARY)$/, "bg4"],
  [/^(BACKGROUND_BASE_LOWEST|PANEL_BG|BACKGROUND_SECONDARY|BACKGROUND_SECONDARY_ALT)$/, "bg3"],
  [
    /^(BACKGROUND_TERTIARY|BACKGROUND_BASE_LOW|CHANNEL_BACKGROUND_DEFAULT|BACKGROUND_MOBILE_SECONDARY)$/,
    "bg3"
  ],
  [
    /^(BACKGROUND_SURFACE_HIGH|BACKGROUND_SURFACE_HIGHER|BACKGROUND_SURFACE_HIGHEST|BACKGROUND_ACCENT|CARD_BACKGROUND_DEFAULT|CARD_SECONDARY_BACKGROUND_DEFAULT|CARD_SECONDARY_BG|CARD_MUTED_BG|EMBED_BACKGROUND|EMBED_BACKGROUND_ALTERNATE|MOBILE_EMBED_BACKGROUND_DEFAULT|MOBILE_THREAD_EMBED_BACKGROUND|BACKGROUND_CODE|GUILD_FOLDER_BACKGROUND)$/,
    "bg2"
  ],
  [
    /^(BACKGROUND_FLOATING|MODAL_BACKGROUND|MODAL_FOOTER_BACKGROUND|MOBILE_ACTIONSHEET_BACKGROUND|MOBILE_ALERT_BACKGROUND_DEFAULT|MOBILE_COACHMARK_BACKGROUND_DEFAULT|MOBILE_COMMAND_BAR_BACKGROUND|MOBILE_COMMAND_CATEGORIES_BACKGROUND|MOBILE_EXPRESSION_PICKER_BACKGROUND_DEFAULT|MOBILE_FLOATINGBAR_BACKGROUND|MOBILE_FLOATINGBAR_BACKGROUND_HIGHER|MOBILE_FLOATING_ACCESSORY_BACKGROUND|MOBILE_KEYBOARD_GAP_BACKGROUND|MOBILE_KEYBOARD_PANEL_BACKGROUND|MOBILE_TOAST_BACKGROUND_DEFAULT|MOBILE_VOICE_PANEL_BACKGROUND|TOAST_[A-Z_]*BACKGROUND$)/,
    "floating"
  ],
  [
    /^(CHAT_INPUT_BACKGROUND|CHAT_INPUT_ACTION_BUTTON_BACKGROUND|CHANNELTEXTAREA_BACKGROUND|INPUT_BACKGROUND_DEFAULT|MOBILE_CHATINPUT_BACKGROUND_DEFAULT|MOBILE_EMOJI_BUTTON_BACKGROUND|MOBILE_GUILDBAR_ICON_BACKGROUND_DEFAULT|MOBILE_LEGACY_BUTTON_SECONDARY_BACKGROUND_DEFAULT|MOBILE_SEGMENTED_CONTROL_BACKGROUND|MOBILE_SEGMENTED_CONTROL_INDICATOR_BACKGROUND|BACKGROUND_MOD_STRONG)$/,
    "bg2"
  ],
  [/^MOBILE_CHATINPUT_BACKGROUND_ACTIVE$|^CARD_PRIMARY_PRESSED_BG$/, "bg1"],
  [/^BACKGROUND_MODIFIER_(HOVER|SELECTED)|^MOBILE_CHANNEL_ITEM_BACKGROUND_SELECTED/, "active"],
  [/^BACKGROUND_MODIFIER_ACTIVE$/, "active2"],
  [
    /^(BACKGROUND_MOD_(NORMAL|SUBTLE|MUTED)|BACKGROUND_APP_LAUNCHER_[A-Z_]+|CARD_SECONDARY_BACKGROUND_ACTIVE|CARD_MUTED_PRESSED_BG|CARD_SECONDARY_PRESSED_BG)$/,
    "hover"
  ],
  [/^MESSAGE_BACKGROUND_HOVER$/, "messageHover"],
  [/^(BG_SURFACE_RAISED|CHAT_BANNER_BG|MOBILE_KEYBOARD_PANEL_BACKGROUND)$/, "bg2"],
  [/^BLUR_FALLBACK(_PRESSED)?$/, "bg1"],
  [/^(CARD_BORDER_DEFAULT|CHECKBOX_BORDER_DEFAULT|CHECKBOX_BORDER_SELECTED_DEFAULT)$/, "border"],
  [/^CHECKBOX_BACKGROUND_DEFAULT$/, "bg1"],
  [/^CHECKBOX_BACKGROUND_SELECTED_DEFAULT$|^CHECKBOX_BACKGROUND_SELECTED_HOVER$/, "accent3"],
  [/^CHECKBOX_ICON_(ACTIVE|SELECTED)$/, "onAccent"],
  // Text.
  [/^TEXT_(NORMAL|DEFAULT)$/, "text3"],
  [/^TEXT_(MUTED|SUBTLE)$|^INPUT_PLACEHOLDER_TEXT_DEFAULT$|^CHANNELS_DEFAULT$/, "textMuted"],
  [/^TEXT_(STRONG|HEADER)/, "text1"],
  [/^MOBILE_TEXT_HEADING_PRIMARY$|^TEXT_INTERACTIVE_(DEFAULT|HOVER)$/, "text2"],
  [/^TEXT_INTERACTIVE_(ACTIVE|SELECTED)$/, "text1"],
  [/^TEXT_(ON_BRAND|INVERTED)|^CONTROL_(PRIMARY|CRITICAL_PRIMARY)_TEXT_DEFAULT$/, "onAccent"],
  [/^MESSAGES_ITEM_CHANNEL_TEXT_DEFAULT$|^TAB_LABEL_TEXT_DEFAULT$/, "text4"],
  [/^INPUT_TEXT_DEFAULT$|^REACTION_TEXT_DEFAULT$/, "text3"],
  [/^MOBILE_UNREADBAR_TEXT_DEFAULT$/, "accent1"],
  [/^REDESIGN_CHANNEL_NAME(_MUTED)?_TEXT$/, "text4"],
  // Icons and tints.
  [/^ICON_(DEFAULT|SUBTLE)$|_TINT$/, "text4"],
  [/^ICON_MUTED$/, "textMuted"],
  [/^ICON_STRONG$/, "text1"],
  [/^CHAT_INPUT_(ACTION_)?ICON_ACTIVE_TINT$|^CHAT_INPUT_SEND_BUTTON_ICON_ACTIVE_TINT$/, "onAccent"],
  [/^INTERACTIVE_(ICON|TEXT)_DEFAULT$|^INPUT_ICON_DEFAULT$|^MOBILE_HEADER_ICON_DEFAULT$|^MOBILE_GUILDBAR_ICON_DEFAULT$|^NAVIGATOR_HEADER_TINT$|^CHANNEL_ICON$/, "text4"],
  [/^INTERACTIVE_(ICON|TEXT)_HOVER$/, "text3"],
  [/^INTERACTIVE_(ICON|TEXT)_(ACTIVE|SELECTED)$/, "text2"],
  [/^INTERACTIVE_MUTED$/, "textMuted"],
  // Selection and pressed tints.
  [/^INTERACTIVE_(ACCENT_)?BACKGROUND_(DEFAULT|HOVER)$|^MOBILE_ANDROID_BUTTON_BACKGROUND_RIPPLE$/, "hover"],
  [/^INTERACTIVE_(ACCENT_)?BACKGROUND_(SELECTED|ACTIVE)$/, "active"],
  [/^CONTROL_ICON_ONLY_BACKGROUND_ACTIVE$/, "active2"],
  [/^CONTROL_[A-Z_]*_BORDER_(DEFAULT|ACTIVE)$/, "border"],
  [/^CONTROL_ICON_ONLY_ICON_DEFAULT$/, "text4"],
  [/^CONTROL_ICON_ONLY_ICON_ACTIVE$/, "text1"],
  [/^MOBILE_LEGACY_BUTTON_SECONDARY_TEXT_DEFAULT$/, "text1"],
  // Buttons.
  [/^CONTROL_PRIMARY_BACKGROUND_(DEFAULT|HOVER)$/, "accent3"],
  [/^CONTROL_PRIMARY_BACKGROUND_ACTIVE$/, "accent4"],
  [/^CONTROL_PRIMARY_BORDER_(DEFAULT|ACTIVE)$/, "accent3"],
  [/^CONTROL_SECONDARY_BACKGROUND_(DEFAULT|HOVER)$/, "bg1"],
  [/^CONTROL_SECONDARY_BACKGROUND_ACTIVE$/, "bg2"],
  [/^CONTROL_SECONDARY_TEXT_DEFAULT$/, "text1"],
  [/^CONTROL_CRITICAL_PRIMARY_BACKGROUND_(DEFAULT|HOVER)$/, "red"],
  [/^CONTROL_CRITICAL_PRIMARY_BACKGROUND_ACTIVE$/, "red"],
  [/^CONTROL_CRITICAL_SECONDARY_(BACKGROUND|BORDER)_DEFAULT$/, "hover"],
  [/^CONTROL_CRITICAL_SECONDARY_(BACKGROUND|BORDER)_ACTIVE$/, "active"],
  [/^CONTROL_CRITICAL_SECONDARY_TEXT_DEFAULT$/, "text1"],
  [/^CONTROL_EXPRESSIVE_/, "accent2"],
  [/^CONTROL_CONNECTED_/, "green"],
  // Borders and dividers.
  [/^(BORDER_(SUBTLE|MUTED)|DIVIDER|MOBILE_COMMAND_BAR_DIVIDER|MOBILE_HEADER_BORDER)$/, "hover"],
  [/^(BORDER_(NORMAL|STRONG|FOCUS)|CHAT_BORDER|MOBILE_CHATINPUT_BORDER_(DEFAULT|ACTIVE))$/, "border"],
  [/^(INPUT_BORDER_(DEFAULT|ACTIVE)|CHECKBOX_BORDER_DEFAULT|TOGGLEBUTTON_BORDER|MOBILE_FLOATING_ACCESSORY_BORDER)$/, "border"],
  [/^(APP_FRAME_BORDER|MOBILE_LEGACY_BUTTON_SECONDARY_BORDER_DEFAULT|MOBILE_COACHMARK_BORDER_DEFAULT|INPUT_BORDER_ERROR_DEFAULT)$/, "buttonBorder"],
  // Mentions and highlights.
  [/^MESSAGE_(MENTIONED|HIGHLIGHT)_BACKGROUND_(DEFAULT|HOVER)$|^MENTION_BACKGROUND$/, "hover"],
  [/^MENTION_FOREGROUND$/, "accent1"],
  [/^KEYWORD_HIGHLIGHT_BACKGROUND$/, "active"],
  // Badges.
  [/^BADGE_NOTIFICATION_(BACKGROUND|BORDER)$/, "red"],
  [/^BADGE_(PRIMARY|EXPRESSIVE|SUCCESS|WARNING|CRITICAL|COMMON|SECONDARY)_(BACKGROUND|BORDER)$/, "accent2"],
  [/^BADGE_(PRIMARY|EXPRESSIVE)_TEXT$/, "onAccent"],
  [/^BADGE_(COMMON|SECONDARY)_TEXT$/, "text2"],
  [/^BADGE_.*_TEXT$/, "onAccent"],
  // Toasts, polls and voice.
  [/^TOAST_/, "floating"],
  [/^POLLS_(VOTED|VICTOR)_FILL$/, "accent3"],
  [/^POLLS_NORMAL_IMAGE_BACKGROUND$/, "bg2"],
  [/^MOBILE_CHAT_NEW_MESSAGE_(TEXT|BORDER)$|^MOBILE_UNREADBAR_TEXT_DEFAULT$/, "accent1"],
  // Settings rows, switches, chips and segmented buttons.
  [/^(TABLEROW_BACKGROUND_DEFAULT|STAGE_CARD_PILL_BG|CUSTOM_STATUS_BUBBLE_BG)$/, "bg1"],
  [/^TABLEROW_BACKGROUND_PRESSED$|^REDESIGN_INPUT_CONTROL_(ACTIVE_BG|SELECTED)$|^DATEPICKER_RANGE_BACKGROUND_(DEFAULT|HOVER)$/, "active"],
  [/^SWITCH_BACKGROUND_DEFAULT$/, "bg2"],
  [/^SWITCH_BACKGROUND_SELECTED_DEFAULT$/, "accent3"],
  [/^SWITCH_BORDER_(DEFAULT|SELECTED_DEFAULT)$/, "border"],
  [/^SWITCH_THUMB_BACKGROUND_(DEFAULT|SELECTED_DEFAULT)$/, "text1"],
  [/^SWITCH_THUMB_ICON_(DEFAULT|ACTIVE)$/, "bg4"],
  [/^TOGGLEBUTTON_BACKGROUND_SELECTED(_HOVER)?$/, "active"],
  [/^TOGGLEBUTTON_BACKGROUND_SELECTED_ACTIVE$/, "active2"],
  [/^TOGGLEBUTTON_(BORDER_(ACTIVE|SELECTED)|ICON_(ACTIVE|SELECTED|SELECTED_HOVER|HOVER))$/, "text2"],
  [/^TOGGLEBUTTON_ICON(_ONLY_ICON)?_DEFAULT$/, "text4"],
  [/^TOGGLEBUTTON_ICON_ONLY_ICON_(SELECTED|SELECTED_HOVER|ACTIVE|HOVER)$/, "text2"],
  [/^REACTION_BACKGROUND_DEFAULT$/, "bg1"],
  [/^REACTION_BACKGROUND_REACTED_DEFAULT$/, "active"],
  [/^REACTION_(BORDER_DEFAULT|BORDER_REACTED_DEFAULT)$/, "border"],
  [/^REACTION_TEXT_(ACTIVE|HOVER|REACTED_DEFAULT)$/, "text2"],
  [/^(RADIO_BORDER_DEFAULT|SPINE_DEFAULT|THREAD_CHANNEL_SPINE)$/, "border"],
  [/^TAB_LABEL_TEXT_FOCUSED$/, "text2"],
  [/^TABLEROW_ICON_COLOR_DEFAULT$/, "text4"],
  [/^TEXT_CODE$/, "text2"],
  // Voice and automod.
  [/^(STATUS_SPEAKING|TEXT_VOICE_SPEAKING)$/, "green"],
  [/^(TEXT_STATUS_ONLINE)$/, "green"],
  [/^(TEXT_STATUS_IDLE)$/, "yellow"],
  [/^(TEXT_STATUS_DND)$/, "red"],
  [/^(TEXT_STATUS_OFFLINE)$/, "textMuted"],
  [/^MESSAGE_AUTOMOD_BACKGROUND_(DEFAULT|HOVER)$/, "active"],
  [/^MOBILE_TYPING_INDICATOR_BACKGROUND_DEFAULT$/, "bg3"],
  [/^(INLINENOTICE_BORDER_INFO|ICON_FEEDBACK_INFO|TEXT_FEEDBACK_INFO|BORDER_FEEDBACK_INFO)$/, "accent2"],
  [/^(ICON_FEEDBACK_NOTIFICATION|BACKGROUND_FEEDBACK_NOTIFICATION)$/, "red"],
  [/^BACKGROUND_FEEDBACK_(INFO)$/, "hover"],
  [/^(MOBILE_VOICE_MESSAGE_RECORDING_LOCK_BACKGROUND_(ACTIVE|DEFAULT)|MOBILE_VOICE_MESSAGE_RECORDING_SPINNER_COLOR)$/, "accent2"],
  [/^MOBILE_VOICE_MESSAGE_RECORDING_LOCK_ICON_(ACTIVE|DEFAULT)$/, "text1"],
  // Anything else keeps Discord's colour unless its own name says what it is.
  [/_TEXT$/, "text3"],
  [/_ICON$/, "text4"],
  [/_BACKGROUND$/, "bg3"],
  [/_BORDER$/, "border"]
];
function base(roles, names2) {
  const colours = {};
  for (const name of names2) {
    for (const [pattern, value] of rules) {
      if (!pattern.test(name)) continue;
      if (value === null) break;
      colours[name] = typeof value === "function" ? value(roles) : roles[value];
      break;
    }
  }
  return colours;
}
function buildColors(names2, mode, hue, saturation) {
  const dark = base(rolesFor(mode === "light" ? "dark" : mode, hue, saturation), names2);
  const light = base(rolesFor("light", hue, saturation), names2);
  return {
    semantic: { dark, darker: dark, midnight: dark, light }
  };
}

// js/settings.tsx
import { useCallback, useState } from "react";
import { ScrollView } from "react-native";
import { jsx, jsxs } from "react/jsx-runtime";
var design = () => valenced.discord.design.Design;
var lazy = (name) => {
  const Component = (props) => {
    const Real = design()[name];
    return /* @__PURE__ */ jsx(Real, { ...props });
  };
  return Component;
};
var Page = (props) => {
  const Real = valenced.components.Page;
  return /* @__PURE__ */ jsx(Real, { ...props });
};
var Stack = lazy("Stack");
var TableRadioGroup = lazy("TableRadioGroup");
var TableRadioRow = lazy("TableRadioRow");
var TableRowGroup = lazy("TableRowGroup");
var TableRow = lazy("TableRow");
function Settings({ api }) {
  const [look2, setLook] = useState(readLook);
  const [changed, setChanged] = useState(false);
  const save = useCallback((patch) => {
    const next = { ...look2, ...patch };
    setLook(next);
    setChanged(writeLook(next) || true);
  }, [look2]);
  const row = (label, subLabel) => /* @__PURE__ */ jsx(TableRow, { label, subLabel }, label);
  return /* @__PURE__ */ jsx(Page, { children: /* @__PURE__ */ jsx(ScrollView, { contentContainerStyle: { paddingBottom: 24 }, children: /* @__PURE__ */ jsxs(Stack, { spacing: 24, children: [
    /* @__PURE__ */ jsx(
      TableRadioGroup,
      {
        title: "Colour",
        value: look2.colour,
        onChange: (next) => save({ colour: next }),
        children: Colours.map((option) => /* @__PURE__ */ jsx(
          TableRadioRow,
          {
            label: option.name,
            subLabel: option.detail,
            value: option.id
          },
          option.id
        ))
      }
    ),
    changed ? /* @__PURE__ */ jsx(TableRowGroup, { children: row(
      "Restart Discord to apply",
      "Valenced keeps the colours a theme had when it was picked, so the new ones arrive on the next start."
    ) }) : null,
    /* @__PURE__ */ jsxs(TableRowGroup, { title: "How it works", children: [
      row(
        "Colours",
        "Every colour keeps the desktop theme's contrast: only the hue moves, so text, icons and buttons stay readable."
      ),
      row(
        "SET BY APPEARANCE THEME",
        "Reads the colour of the theme set in Discord's Appearance settings and paints Midnight in it. The colour is the theme's own; nothing is painted over it."
      ),
      row(
        "Light and dark",
        "On the light Appearance theme the theme uses its light palette. Ash, Dark and Onyx all use the dark one."
      )
    ] }),
    /* @__PURE__ */ jsx(TableRowGroup, { title: "About", children: row(
      "Midnight Mobile",
      "Colours and roles from refact0r's Midnight (MIT). The licence notice ships in assets/NOTICES.txt."
    ) })
  ] }) }) });
}

// js/index.tsx
import { jsx as jsx2 } from "react/jsx-runtime";
var names = [];
var look = readLook();
function colorsFor(current, raw, tokenNames) {
  const colour = colourOf(current.colour);
  const appearance = colour.fromAppearance ? appearanceColour(raw) : void 0;
  return buildColors(
    tokenNames,
    colour.mode,
    appearance?.hue ?? colour.hue,
    appearance?.saturation ?? colour.saturation
  );
}
async function refreshColors() {
  try {
    const state = JSON.parse(
      callNativeMethodSync("valenced.themes.getState", [])
    );
    const colors = state?.colors;
    if (colors?.plugin !== manifest_default.id) return;
    const raw = Tokens.RawColor;
    const values = colorsFor(readLook(), raw, names);
    if (JSON.stringify(colors.values) === JSON.stringify(values)) return;
    await callNativeMethod("valenced.themes.setColors", [
      JSON.stringify({ ...colors, values })
    ]);
  } catch {
  }
}
var index_default = plugin({
  preInit({ themes }) {
    look = readLook();
    themes.registerGroup("midnight", {
      name: "Midnight",
      description: "Midnight by refact0r, for Discord mobile."
    });
  },
  init({ themes }) {
    names = Object.keys(Tokens.SemanticColor);
    themes.registerTheme("midnight", "midnight", {
      name: "Midnight",
      description: "Midnight by refact0r: navy panels in the colour picked in its settings, in true black, or in the colour of the Appearance theme.",
      getColors: (discord) => colorsFor(readLook(), discord?.raw, names)
    });
  },
  async start() {
    await refreshColors();
  },
  SettingsComponent: (props) => /* @__PURE__ */ jsx2(Settings, { ...props })
});
export {
  colorsFor,
  index_default as default
};
