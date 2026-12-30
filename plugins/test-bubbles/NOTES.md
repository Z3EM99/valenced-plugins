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

`plugin.jar` is the Floating Bubbles 1.0.40 jar with two strings renamed inside `classes.dex`, both
byte-for-byte the same length so nothing else in the file moves:

- `com.z3em99.chat-bubbles` -> `com.z3em99.test-bubbles` (the id every native method is registered
  under: `registerNativeMethod("$ID.state")` and the rest)
- `com/z3em99/chatbubbles/ChatBubblesPlugin` -> `com/z3em99/testbubbles/TestBubblesPlugin` (the entry
  class in `dist.android.class`), including its `$$ExternalSyntheticLambda` classes

The dex checksum and signature in the header were recomputed afterwards. There is no Android or
Kotlin toolchain on the machine this was built on, so the jar could not be recompiled; the Kotlin
source here (`ChatBubblesPlugin.kt`) is Floating Bubbles' own, unchanged, and a proper rebuild should
change `package com.z3em99.chatbubbles` to `com.z3em99.testbubbles`, the file and class to
`TestBubblesPlugin`, and `private const val ID` to `com.z3em99.test-bubbles`.

## Building

    npm install esbuild
    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client
