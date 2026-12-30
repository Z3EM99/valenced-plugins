# Test (com.z3em99.test-bubbles)

A copy of Floating Bubbles (`com.z3em99.chat-bubbles` 1.0.40) under its own plugin id, with server
stickers and emojis drawn in the panel. Same bubble, same panel, same settings page; the only
additions are `js/expressions.ts` and the three places in `js/chat.ts` that call it.

## What changed against Floating Bubbles 1.0.40

- `js/expressions.ts` (new): reads the two ways an expression arrives. Discord's own markup
  (`<:name:id>`, `<a:name:id>`, `sticker_items`) was already drawn by the jar; the plugin shapes -
  a markdown link `[name](https://cdn.discordapp.com/emojis/<id>.webp?size=48&name=...)` and a
  sticker link `.../stickers/<id>.<png|gif>?size=160`, which is how Fake Nitro sends them on an
  account without Nitro - used to reach the panel as text. An emoji, from either shape, becomes one
  `\uFFFC` placeholder with its picture in the message's `emojis` list, which is the shape the jar
  draws. A sticker link leaves the line and becomes a picture in `images`.
- `js/chat.ts`: `panelBody` builds a row's line and its pictures in one pass; the push carries them;
  the copy of his own reply shown while a send settles uses the same drawing, and
  `emojiSignature` folds links and tokens to the same shortcode so Discord's echo is recognised.
- An animated token (`<a:name:id>`) is now a placeholder too. The jar's `bodyText` only enters its
  emoji path when the line contains `"<:"` (or `@` / `\uFFFC`), so an animated token on its own was
  printed as raw text on 1.0.40. Handing it over as a placeholder fixes that without touching the
  jar.
- `js/settings.tsx`: the page title reads "Test" instead of "Floating Bubbles". Nothing else.

## The jar

Version 1.0.0 shipped a dex with two strings overwritten inside Floating Bubbles' own jar. That cannot work:
the class definitions in the dex still said `com/z3em99/chatbubbles/...`, so the class the manifest named did not
exist and Android refused to load it ("Didn't find class com.z3em99.testbubbles.TestBubblesPlugin"). dexdump rejects
that file outright: `Out-of-order string_ids: 'Lcom/z3em99/testbubbles/TestBubblesPlugin;' then
'Lcom/z3em99/chatbubbles/ChatMessage;'`.

1.0.1 is compiled instead, from Floating Bubbles' own Kotlin, now at
`src/main/kotlin/com/z3em99/testbubbles/TestBubblesPlugin.kt`. Against 1.0.40's source five lines differ and nothing
else:

- `@file:JvmName("ChatBubblesPlugin")` -> `@file:JvmName("TestBubblesPlugin")`
- `package com.z3em99.chatbubbles` -> `package com.z3em99.testbubbles`
- `private const val TAG = "ChatBubbles"` -> `"TestBubbles"`
- `private const val ID = "com.z3em99.chat-bubbles"` -> `"com.z3em99.test-bubbles"`
- the top-level `val chatBubbles = plugin {` -> `val testBubbles = plugin {`

Every native module is registered as `"$ID.<name>"`, so all 21 follow the new id from that one constant.

Built with Temurin JDK 25, Android SDK build-tools 36.0.0, Gradle 9.6.1, against the Valenced plugin API
(`app.valenced.plugins`, `app.valenced.xposed.api`) from mavenLocal, through the community build's
`:plugins:<name>:dexJar` task. That task produces the single-entry jar this package carries.

Checked in the built dex: 117 classes, all under `com/z3em99/testbubbles/`; entry class
`Lcom/z3em99/testbubbles/TestBubblesPlugin;` present; 21 method names under `com.z3em99.test-bubbles.` - the same set
the 1.0.0 jar carried; and no `chatbubbles` or `chat-bubbles` string anywhere in the file.

The script asks for `com.z3em99.test-bubbles.toast`, which no jar has ever registered, 1.0.40 included. That call has
always been a no-op and is left as it was.

## Building

    npm install esbuild
    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client
