# Bubbles Test (com.z3em99.bubbles-test)

A copy of Floating Bubbles 1.0.41 under its own plugin id and entry class, so it installs beside the
real one. The real plugin is untouched at 1.0.41.

## What this copy changes

- **Send emoji and stickers as** (Settings, Sending): Links, the default, sends the link a sticker or
  emoji picker tap has always sent. Real sends the sticker as a sticker message (`sticker_ids`, with
  `nonce`, `ttl` and `tts`) and an emoji as Discord's own markup (`<:name:id>` / `<a:name:id>`), then
  falls back to the link on any failure and says so in the log. Real needs Nitro; the link works on
  every account.
- The native half grew a second method, `takeExpression`: a picker tap now arrives as a record
  (`{link, real, sticker}`) instead of a ready-made string, so the script picks the shape and a change
  of setting never needs a new tap.
- The row shown while a send settles matches what was actually sent: a real sticker shows the
  sticker's picture with no link text, and a real emoji shows the emoji (drawn from its link shape,
  because the panel leaves a bare `<:name:id>` token to the jar, which does not draw it in a row this
  side builds).

## Identity

`plugin.jar` is a real Kotlin compile under the new identity, not a renamed dex:

- package `com.z3em99.bubblestest`, entry class `com.z3em99.bubblestest.BubblesTest`
  (`@file:JvmName("BubblesTest")`, source `BubblesTest.kt`), plugin field `bubblesTest`
- every native method under `com.z3em99.bubbles-test` (22 of them)
- no occurrence of `chatbubbles` or `chat-bubbles` anywhere in the dex

## Building

    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client
    ./gradlew :plugins:bubblestest:dexJar
