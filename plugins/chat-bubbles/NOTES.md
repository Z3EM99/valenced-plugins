# Floating Bubbles (com.z3em99.chat-bubbles)

## What 1.0.49 adds over 1.0.48

The floating bubble now comes back where it was left. Until now its position lived only in the
window: every launch, and every re-add after Hide or the switch, put it back at the right edge a
third of the way down.

- `bubble-position.txt` in the plugin's own storage dir, holding the place as two fractions of the
  room the bubble has to move in, so a rotation or a screen of another size keeps the same relative
  spot.
- The fractions are written when the bubble is dropped after a drag (a drop on the dismiss target is
  not saved), and read at start beside the panel's own position.
- When the bubble window is added, a saved place is restored and clamped to the screen exactly as
  the panel's is; with no saved place the old default stands.
- Two log lines, "bubble position saved" and "bubble put back where it was left", so the next log
  names it. Nothing in the script changed, and no new setting was added.

## What 1.0.48 changes against 1.0.47

A user with a cut-out profile picture saw it drawn on a blue disc, in the panel and on the floating
bubble. Both discs are the stand-ins for a missing picture, and both were painted under a real one.

- `AvatarView.onDraw` (every avatar slot: panel header, message row avatars, DM row icons, guild
  chips, group rows) paints its blurple fallback only when there is no picture.
- `BubbleView.onDraw` (the floating bubble's skin) paints its blurple disc only when there is no
  avatar; the ring still draws, so the bubble keeps its edge.
- A cut-out picture therefore shows its transparency: in the panel it sits on the panel, and on the
  bubble the app shows through the transparent parts.
- Nothing else changed: the send-as setting, the hide-while-Discord-is-open switch and the
  settings-store fix are exactly as 1.0.47 left them, and the script is byte for byte the same file.

## What 1.0.47 changes against 1.0.46

Settings were reset on every relaunch: the script wrote them to the client's store but only ever
read them when the settings page was opened, so each launch rebuilt the bubble from the defaults.

- The plugin now declares the store on itself - `jsonStorage: { load: true, default: DEFAULTS }` -
  so the client creates it and hands it to `start()`.
- `start()` binds it before anything reads a setting, so the first options pushed to the native half
  are the saved ones.
- If the store says it is still loading (`loaded === false`), the plugin waits for `get()` and then
  applies the options again, logging "storage: loaded after start, so the settings were sent again".
  This is the same pattern Message Bubbles uses.
- Nothing else changed: the send-as setting, the hide-while-Discord-is-open switch and the sticker
  path are as 1.0.46 left them, and the jar is byte for byte the same file.

## What 1.0.46 changes against 1.0.43

The sticker path proven in Bubbles Test 1.0.1, carried over unchanged:

- A real sticker send tries `sendStickers(channelId, [id], undefined, {})` first - the client's own
  sticker path, what Discord's sticker button uses and what fake-nitro patches - with the id as a
  string, then `sendMessage`, `_sendMessage` and `sendMessage(..., {nonce})` as fallbacks.
- Every attempt logs itself: the id with its type and length, whether `sendStickers`, `sendMessage`
  and `_sendMessage` exist on the module, the payload keys, "is not on this build" for a missing
  shape, "was refused: <message, code, status, retry after>" for a throw or a rejected promise, and
  "no sticker shape took it" before the link fallback.
- Nothing else moved: the send-as setting (Links default, Real with fallback) and the
  hide-while-Discord-is-open switch are exactly as 1.0.43 left them, and the jar is byte for byte
  the same file.

## What 1.0.45 changes against 1.0.43

Real sticker sends were failing on his phone: the tap reached the script and then Discord showed
"Failed to send message", and the link fallback went instead. The cause is the method, not the
payload. This client's message actions carry a separate `sendStickers(channelId, stickerIds, _,
extraData)`, which is what Discord's own sticker button uses and what fake-nitro patches;
`sendMessage` builds an ordinary message from content and attachments and drops `sticker_ids`, so a
sticker handed to it arrives as an empty message and is refused.

- A real sticker send now tries `sendStickers(channelId, [id], undefined, {})` first, with the id as
  a string, then the three `sendMessage` shapes as fallbacks.
- Every attempt logs itself: the sticker id with its type and length, whether `sendStickers`,
  `sendMessage` and `_sendMessage` exist on the module, the payload's keys, "is not on this build"
  for a missing shape, and "was refused: <message, code, status, retry after>" for a throw or a
  rejected promise, then "no sticker shape took it" before the link fallback.

1.0.44 carried the logging alone and was not published.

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
