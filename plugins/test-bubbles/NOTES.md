# Test (com.z3em99.test-bubbles) 1.0.1 - real Kotlin build

1.0.0 shipped a byte-patched dex: the id and entry-class strings were overwritten inside the jar built from
Floating Bubbles 1.0.40, so the dex kept its old class definitions and Android could not load the class the manifest
named. dexdump on that jar refuses it outright:

    Failure to verify dex file 'classes.dex': Out-of-order string_ids:
    'Lcom/z3em99/testbubbles/TestBubblesPlugin;' then 'Lcom/z3em99/chatbubbles/ChatMessage;'

1.0.1 is compiled from the original source instead.

## Source

`src/main/kotlin/com/z3em99/testbubbles/TestBubblesPlugin.kt` is the 3,400-line `ChatBubblesPlugin.kt` from
`com.z3em99.chat-bubbles@1.0.40` with five lines changed and nothing else:

- `@file:JvmName("ChatBubblesPlugin")` -> `@file:JvmName("TestBubblesPlugin")`
- `package com.z3em99.chatbubbles` -> `package com.z3em99.testbubbles`
- `private const val TAG = "ChatBubbles"` -> `"TestBubbles"`
- `private const val ID = "com.z3em99.chat-bubbles"` -> `"com.z3em99.test-bubbles"`
- the top-level `val chatBubbles = plugin {` -> `val testBubbles = plugin {`

Every native module is registered as `"$ID.<name>"`, so all 21 follow the new id from that one constant.

## Toolchain

Temurin JDK 25, Android SDK build-tools 36.0.0, Gradle 9.6.1, the Valenced community build with `mavenLocal()` for the
plugin API. Task: `:plugins:testbubbles:dexJar`. Produces a single-entry jar holding `classes.dex`.

## Verified in the built dex

- 117 classes, all under `com/z3em99/testbubbles/`.
- Entry class `Lcom/z3em99/testbubbles/TestBubblesPlugin;` present, matching the manifest's `dist.android.class`.
- 21 method names under `com.z3em99.test-bubbles.`: clearLog, closePanel, log, openColorWheel, openOverlaySettings,
  permission, pushChat, restoreDraft, setAppState, setDms, setEnabled, setOptions, setPanelNote, setSendAvailable,
  setSettingsOpen, showBubble, state, takeColor, takeHideRequest, takePickedChannel, takeSend.
  The set is identical to the one the patched 1.0.0 jar carried, so the JS finds what it looked for.
- No `chatbubbles` or `chat-bubbles` string anywhere in the dex.

## Package

`com.z3em99.test-bubbles@1.0.1.zip`, three files at the root:

| File | Size | sha256 |
|---|---|---|
| index.js | 49,374 B | `3d0d3c296854c9b96e5ebb9ce7a8bb5ed930fbaaa90a56cbd6b98b6bfabf233f` |
| manifest.json | 562 B | `5d254df0a6db072327c7c451d44a6b5c65a9c6c4cff81c5dba83a56d2a3c5c35` |
| plugin.jar | 71,833 B | `d6c81838d9794ac1e4afbdca34aae55f9f56ae6415c655d804397ea2aacb2928` |

index.js is byte-for-byte the 1.0.0 script, unchanged. The manifest is the 1.0.0 manifest with the version at 1.0.1.

## Open, not fixed here

The JS asks for `com.z3em99.test-bubbles.toast`, which no jar has ever registered - not 1.0.40 either. That call has
always been a no-op. Fixing it means a JS change, which this build was told not to make.
