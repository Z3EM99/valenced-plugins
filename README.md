# Z3EM_EGY Valenced Plugins

My plugins for [Valenced](https://valenced.app).

Add this repository in the app: **Settings -> Valenced -> Plugins -> gear icon -> add repository URL**, then paste:

```
https://github.com/Z3EM99/valenced-plugins
```

Valenced reads the plugin list from GitHub Pages and checks for updates at most once an hour.

## Plugins

### Liquid Chat

`com.z3em99.liquid-chat` - gives the message bar a frosted liquid-glass look: blur, saturation, a colour tint, a top highlight, rounded corners, a thin border and a soft shadow.

Settings for the plugin:

- **Strength** - Clear / Regular / Strong presets, plus a number slider (0-100) that stays in sync with the presets
- **Colour** - White, Blue (default), Violet, Rose, Mint
- **Fine tuning** - opacity, blur, corner radius, highlight, border and shadow, with a live preview at the top of the settings screen

### Mic Test

`com.z3em99.mic-test` - hears your microphone live, and can record it back, so you can check and tune the mic. The test sits in **Settings -> Voice** under a **Mic Test** heading, and on the plugin's own page.

How the test works:

- **Hear yourself live** - your microphone goes straight out of the speaker as you speak, through Discord's own voice engine, so what you hear is the audio a call would send. Discord's own echo cancellation and noise suppression stay on, so the mic does not pick the speaker back up; headphones help if the speaker feeds back anyway
- **Record and hear it** - records up to 10 seconds and plays it back, for a build where live monitoring stays silent. If playback fails, the reason is shown on the screen
- **Reading the level** - a bar that barely moves means the mic is quiet or too far away; one pinned at the top means you are too loud or too close
- Nothing is sent anywhere, and a recording stays on the phone

### Muted Folder Mentions

`com.z3em99.muted-folder-mentions` - hides the mention count on muted servers that sit inside a folder, on the server icon and on the folder icon.

Settings for the plugin:

- **Hide mention count** (on by default)
- **Also hide the unread dot** (off by default)

## Themes

### Midnight

`com.z3em99.midnight` - Midnight for Discord mobile, from [refact0r's desktop theme](https://github.com/refact0r/midnight-discord): navy panels, soft text and accents, in fourteen colours, in OLED black, or in the colour of your Appearance theme.

Pick **Midnight** in **Valenced Settings -> Themes -> Color themes**. The theme's own settings hold:

- **Colour** - Blue (the desktop theme's own, default), Indigo, Purple, Lavender, Pink, Red, Coral, Orange, Gold, Lime, Green, Mint, Cyan and Silver, over Midnight's navy panels
- **OLED** - fully opaque true black, like a switched-off screen
- **SET BY APPEARANCE THEME** - takes its hue and saturation from the theme set in Discord's Appearance settings, using Discord's live raw palette, and falls back to blue until that palette is loaded

Changes apply after a restart, because Valenced keeps the colours a theme had when it was picked.

Credits and licences: colours and roles from [refact0r's Midnight](https://github.com/refact0r/midnight-discord) (MIT). The full notice is in `themes/midnight/assets/NOTICES.txt` and ships inside the theme's ZIP.

## Layout

Each folder under `plugins/` is one plugin. A plugin is JS-only when it has only a JS entry file, and native when it has a `src/main` folder. Each release builds the plugins and publishes them to the `gh-pages` branch, which serves the plugin index and the ZIP files.
