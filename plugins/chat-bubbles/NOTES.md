# Floating Bubbles (com.z3em99.chat-bubbles)

## What 1.0.43 changes against 1.0.42

- The "Hide the bubble while Discord is open" switch is back, exactly as it was in 1.0.41: the row in
  Settings -> Bubble with the same wording, the `autoHideInDiscord` stored value (off by default), the
  payload field, the script's AppState listener and `setAppState` call, the native `setAppState`
  method, and the code path behind it. With it on, opening Discord closes the panel and takes the
  bubble away as it used to; with it off, both stay.
- The send-as setting is untouched.

## What 1.0.42 adds over 1.0.41

- A setting, Settings -> Sending, "Send emoji and stickers as": Links (the default, what a picker tap
  has always sent) or Real. Real sends a sticker as a sticker message (`sticker_ids`, with `nonce`,
  `ttl` and `tts`) and an emoji as Discord's own markup (`<:name:id>`, `<a:name:id>`), and falls back
  to the link on any failure, saying so in the log. Real needs Nitro; the link works everywhere.
- A picker tap now reaches the script as a record `{link, real, sticker}` through a second native
  method, `takeExpression`, instead of a ready-made string, so the script chooses the shape and a
  change of setting never needs a new tap.
- The row shown while a send settles matches what actually went out: a real sticker shows the
  sticker's picture with no link text, and a real emoji shows the emoji (drawn from its link shape,
  because the panel leaves a bare `<:name:id>` token to the jar, which does not draw one in a row the
  script builds).

## What 1.0.42 removes

- The "Hide the bubble while Discord is open" switch is gone: the setting, its stored value, the
  payload field, the script's AppState listener and `setAppState` call, the native `setAppState`
  method, and the code path behind it. Opening Discord no longer closes the panel or takes the
  bubble away; nothing but the switch, a Hide tap, the unread filter or the script going away hides
  the bubble.

A floating bubble over every app holding your newest DM, with a glass panel to read and reply
without opening Discord. 1.0.41 carries the server emoji and sticker work that was built and proven
on the Test copy, back on this plugin's own identity.

## What 1.0.41 adds over 1.0.40

- The panel draws server emojis and stickers, from Discord's own markup (`<:name:id>`,
  `<a:name:id>`, `sticker_items`) and from the plugin's link shapes, as pictures instead of text
  (`js/expressions.ts`, and the places in `js/chat.ts` that call it).
- A picker inside the panel: a tab per kind (emojis, stickers), a search field, a chip row of the
  servers with their icons and counts, a grouped "All" view, and a tile grid that sends the emoji or
  sticker into the chat. The lists are built only when the panel asks for a tab, never on the poll.
- Pictures load through a bounded pool counted by running work, an LRU cache with a memory budget
  shared by emoji and server icons, a placeholder tile that is swapped when the picture lands, and a
  one minute memory of a failed url.
- The emoji store is read by guild id first, which is the shape this client answers with: an object
  whose keys do not enumerate. A walked record and a guild's own list are unioned in behind it, and
  the log prints each count, so a tab that draws nothing says why.

## The script never throws while the client loads it

The client catches a throw out of a plugin's script while it is being evaluated, or in
preInit/init/start, and calls the plugin's own disable(), which writes the enabled flag out of the
active slot: the plugin is then off on every reload and cold start until it is turned on by hand.

- Every client export is a lazy token (`build.mjs`): a function-shaped proxy that forwards calls,
  construction and property reads to whatever the client has at that moment. Nothing is read from
  the client while the script is loading, and the harness proves it with a counting getter.
- The jsx runtime is read when an element is drawn, and a lazy token used as an element type is
  resolved there.
- `start()` is a wrapper around `startOnce()`: a throw is logged and the start retried five times,
  1.2s apart, and never propagates. `resolveSendPath`, the message-event subscription, the timers
  and the cleanup all run through `guard()`.

## Native half

`src/main/kotlin/com/z3em99/chatbubbles/ChatBubblesPlugin.kt` is the entry class the manifest names;
`PickerLogic.kt` is the picker's own logic in plain Kotlin (shown expressions, server chips, grouped
lists, the bounded pool, the LRU store), checked on a plain JVM rather than on a phone.

## Building

    npm install esbuild
    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client

The jar is built by the repo's Gradle: `./gradlew :plugins:chat-bubbles:dexJar`, which writes
`plugins/chat-bubbles/build/outputs/plugin/plugin.jar`.
