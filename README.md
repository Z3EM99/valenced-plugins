# Z3EM_EGY Valenced Plugins

My plugins for [Valenced](https://valenced.app).

Add this repository in the app: **Settings -> Valenced -> Plugins -> gear icon -> add repository URL**, then paste:

```
https://github.com/Z3EM99/valenced-plugins
```

Valenced reads the plugin list from GitHub Pages and checks for updates at most once an hour.

## Plugins

### AI

`com.z3em99.ai` - a chat with an AI, built like a DM, with your own key.

- The **AI** row above your DM list opens a full chat: header, conversation in bubbles, and the same message bar as a DM. The sparkle beside a message box opens the same chat, with the message you replied to (or what you typed) as the first thing to answer.
- The conversation is kept on the phone, so it is still there when you come back. **+** in the header starts a new one.
- Search in the header looks through everything said in the chat and takes you to the message.
- Long-press a bubble for **Copy**, **Retry** and **Delete**. The last answer also carries Copy and Retry under it.
- Settings: **Provider** (Groq, Gemini, OpenAI, Cloudflare Workers AI or OpenRouter), **API key**, **Account ID** for Cloudflare, **Model**, **Answer language** (Auto, English or Arabic), **Context** (the message alone, or the 3 above it), and the DM list row on or off.
- **Copy log** and **Reload** sit at the bottom of the settings page.
- The key stays on the phone and goes only to the provider you pick. A busy model says "Model busy, try again." with a **Retry**; the long error stays in the log.

### Search Everywhere

`com.z3em99.search-everywhere` - one search box for every server and DM you are in, and a tap to land on what it finds.

- A search button sits in the server list, directly under the chat icon, and opens the search sheet.
- Type two letters and the search starts on its own; rows fill in as each server answers, with a count of what it has found so far. The sheet sits above the keyboard, so the results stay in view while typing.
- Each row shows the server and channel (or the DM or group DM), the message with what you searched for picked out, and who sent it when. Tapping a row opens the chat on that message.
- Settings are two switches, **Servers** and **DMs** - either one alone, or both - a **Blocked servers** and **Blocked DMs** picker that leaves chosen servers and chats out of every search, and **Copy log**.

### Jump to Date

`com.z3em99.jump-to-date` - opens a calendar in the chat you are in, and lands you on the first message of the day you pick.

- A calendar button sits beside the name of the chat in the header. Tapping it opens the month you are on.
- Three small wheels at the top of the sheet, day, month and year, turn to any date in a moment; **Go** jumps to it, and the grid turns to match.
- Pick any day and the chat opens on the first message sent that day. **Prev day** and **Next day** under the grid step one day at a time, and **Today** goes to today's first message.
- Every day is tappable, including days with nothing in them: an empty day says "No messages on ..." rather than doing nothing, and a chat whose history you cannot read says so.
- The day's first message is found with a single request to Discord, from the time every message ID already carries, so it works in chats Discord's own search cannot reach.

Settings for the plugin:

- **Button in the chat header** - on by default; turning it off removes the button
- **Week starts on** - Saturday (default), Sunday or Monday
- **Copy log** - puts the plugin's recent lines on the clipboard

### Transparent Chat

`com.z3em99.liquid-chat` - gives the message bar a frosted, see-through look: blur, saturation, a colour tint, a top highlight, rounded corners, a thin border and a soft shadow.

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

### Copy Look

`com.z3em99.copy-look` - copies the look of the profile you are looking at onto your own, after a preview. A **Copy look** button sits next to the name on any profile; the plugin's own page has a name search for the people Discord already knows on the phone.

What can be copied, each with its own switch in the sheet:

- **Avatar** and **banner**
- **Accent colour**, with the profile's theme colours
- **Avatar decoration** and **profile effect**
- **Nameplate** and **profile frame**
- **Server tag** - the sheet names the server behind the tag. If you are in that server it offers a button to open it; if you are not, it offers the invite when the server has a public one, and says plainly when the server is private.

Your name, bio and badges are never copied. Nothing changes until you press **Apply to my profile**, and each part reports on its own if Discord refused it.

### Shortcuts

`com.z3em99.snippets` - save a phrase under a short code, and have it swapped in when you send.

- Write your message as usual, with one shortcut or several, anywhere in it. When you send, every shortcut in the message becomes its full phrase, in place. Nothing changes in the box while you type.
- Any shortcut works. Case does not matter, and the Arabic keyboard's `؛` counts as `;`.
- **Expand inside a message** at the top of the page decides the two modes. On (default): shortcuts expand anywhere in the message. Off: only when the whole message is the shortcut.
- The settings page is titled Text shortcuts: pairs sit under the first letter or digit of the shortcut, each with its own switch so a single pair can be turned off without deleting it. **+** opens Add shortcut (Shortcut and Expanded phrase), and tapping a row edits it. The editor refuses a shortcut another pair already uses.
- The trash turns the list into selection mode: a circle on every row, **All** to pick everything, the header counting what is picked, and the trash again deleting the picked rows after asking ("Delete 2 text shortcuts?").
- A fresh install has no examples at all.

### Profile Actions

`com.z3em99.profile-actions` - five extra rows in the **...** menu on any profile, directly above Ignore, Block and Report App.

- **Save Profile Picture** and **Save Profile Banner** - the full size image, saved to the phone's gallery
- **Copy Banner Color**, **Copy Primary Profile Theme** and **Copy Accent Profile Theme** - the profile's colours as hex codes. A colour the profile does not have keeps its row, dimmed and untappable, so you can see it exists
- The settings page has one switch per row, all on by default, so you choose which of the five appear

### Muted Folder Mentions

`com.z3em99.muted-folder-mentions` - hides the mention count on muted servers that sit inside a folder, on the server icon and on the folder icon.

Settings for the plugin:

- **Hide mention count** (on by default)
- **Also hide the unread dot** (off by default)

### Silent

`com.z3em99.silent` - one plugin for the quiet versions of six things Discord tells people about. Each has its own switch, in a settings page built from Discord's own rows, so it follows whatever theme the app is on.

- **Silent Edit** - your edit arrives as the new text with no `(edited)` mark. Discord has no such thing, so the old message is replaced by a new one with the same content.
- **Silent Leave** - leaving a group DM does not tell the people in it.
- **Silent Typing** - the typing indicator never shows for you.
- **Silent Mentions** - mentions stay in the message, nobody is notified. Replies do not ping either.
- **Silent Messages** - every message you send arrives without a notification.
- **Silent Call** - the call connects, their phone does not ring.

There is a **Copy log** button on the page for when something does not work.

Every switch is on, and each takes effect without a reload.

### Role Text Color

`com.z3em99.role-text-color` - draws a message in the colour of the role that gives its author their name colour: the highest role with one. Servers only; DMs, webhooks and authors with no coloured role keep Discord's own text colour.

A role with more than one colour (a gradient role) shows its primary colour, because the chat view paints message text with a single colour.

There is a switch on the plugin's page, and a **Copy log** button for when something does not work.

## Themes

Theme plugins show up in **Settings -> Valenced -> Themes**, not in the plugin list. They change what is drawn on this phone only; nothing is written to the account.

### Fonts & Emojis

`com.z3em99.fonts-emojis` - fonts and emoji sets, picked in **Settings -> Valenced -> Themes**. Each font row says which languages it covers and shows a sample in each of them.

Fonts:

- **Cairo** - Arabic, English, Spanish. Also replaces Discord's Noto Sans, which is the font it falls back to for Arabic
- **Aref Ruqaa** - Arabic, English. Also replaces Noto Sans
- **Montserrat**, **Nunito**, **Comfortaa**, **Lobster** - English, Spanish, Russian, Greek, Vietnamese
- **Caveat** - English, Spanish, Russian
- **Monocraft** - English, Russian, Greek
- **Light**, **Condensed**, **Serif**, **Monospace** - English, Spanish, Russian, Greek, Vietnamese. None of them has Arabic, so Arabic text falls back to the phone's font
- **System font** - the phone's own font

Emoji sets: **Noto Color Emoji**, **Twemoji**, **Blobmoji**, **OpenMoji** and **Fluent Emoji**, each drawn in place of Discord's own Twemoji images.

Fonts and emoji apply after a reload; the Themes page shows a reload button when one is needed.

Credits, with the licence files shipped inside the plugin under `assets/licenses/`:

- **Cairo** - Copyright 2009 The Cairo Project Authors, SIL OFL 1.1
- **Aref Ruqaa** - Copyright 2015-2020 The Aref Ruqaa Project Authors, SIL OFL 1.1
- **Montserrat** - Copyright 2024 The Montserrat.Git Project Authors, SIL OFL 1.1
- **Nunito** - Copyright 2014 The Nunito Project Authors, SIL OFL 1.1
- **Comfortaa** - Copyright 2011 The Comfortaa Project Authors, SIL OFL 1.1
- **Caveat** - Copyright 2014 The Caveat Project Authors, SIL OFL 1.1
- **Lobster** - Copyright 2010 The Lobster Project Authors, SIL OFL 1.1
- **Monocraft** - Copyright (c) 2022 Idrees Hassan, SIL OFL 1.1
- **Light** (Inter) - Copyright 2020 The Inter Project Authors, SIL OFL 1.1
- **Condensed** (Roboto Condensed) - Copyright 2011 The Roboto Project Authors, SIL OFL 1.1
- **Serif** (Noto Serif) - Copyright 2022 The Noto Project Authors, SIL OFL 1.1
- **Monospace** (JetBrains Mono) - Copyright 2020 The JetBrains Mono Project Authors, SIL OFL 1.1
- **Noto Color Emoji** - Copyright 2021 Google Inc., SIL OFL 1.1
- **Blobmoji** - Copyright Constantin A. and contributors; font under SIL OFL 1.1, tools under Apache 2.0
- **Twemoji** - Twemoji Mozilla build by Mozilla, code under Apache 2.0, emoji art by Twitter under CC-BY 4.0
- **OpenMoji** - the OpenMoji project (openmoji.org), CC BY-SA 4.0; shipped as the OpenMoji color CBDT font build 17.0
- **Fluent Emoji** - emoji artwork by Microsoft (github.com/microsoft/fluentui-emoji), MIT; the font file itself is the Carbone Emoji project's build of that artwork, MIT

## Layout

Each folder under `plugins/` is one plugin. A plugin is JS-only when it has only a JS entry file, and native when it has a `src/main` folder. Each release builds the plugins and publishes them to the `gh-pages` branch, which serves the plugin index and the ZIP files.
