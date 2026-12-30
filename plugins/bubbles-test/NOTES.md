# Bubbles Test (com.z3em99.bubbles-test)

## 1.0.3: the floating bubble keeps a cut-out picture's transparency too

1.0.2 took the blurple disc out from under a picture in `AvatarView`, which is every avatar slot in
the panel (header, message rows, DM rows, guild chips, group rows). He still saw blue, and the
reason is the second disc: `BubbleView`, the floating bubble, painted its own blurple skin under the
chat's picture and clipped the picture to the same oval.

- `BubbleView.onDraw` now draws the skin only when there is no avatar, exactly as `AvatarView` does.
- The ring still draws, so the bubble keeps its edge; the transparent parts of a cut-out profile
  picture now show the app behind it.
- Trade-off, deliberate: a cut-out pfp makes the bubble see-through. Keeping the skin under a
  picture is what painted the blue in the first place.

## 1.0.2: a profile picture keeps its transparency

A user with a cut-out profile picture saw it drawn on a blue disc in the panel: the transparent
parts of her pfp came out blurple.

- Cause: `AvatarView.onDraw` painted its fallback disc - `0xFF5865F2`, blurple - before drawing the
  picture, then clipped the picture to the same oval. Every transparent pixel of the pfp therefore
  showed the disc. The disc is the stand-in for a missing picture, not a backdrop for a real one.
- Fix: the disc is drawn only when there is no picture at all, so the initials and the placeholder
  outline still have their disc, and a real pfp now sits on the panel with its own transparency.
- One class, one condition; nothing else changed. The same pattern still exists in `BubbleView`
  (the floating bubble's own skin behind its avatar) and was deliberately left alone.

A copy of Floating Bubbles under its own id and entry class, so it installs beside the real plugin.
The real chat-bubbles is untouched at 1.0.43.

## 1.0.1: real stickers through the client's own sticker path

Real sticker sends failed on the real plugin: the tap reached the script and Discord answered
"Failed to send message", then the link fallback went instead. The cause is the method, not the
payload. This client's message actions carry a separate `sendStickers(channelId, stickerIds, _,
extraData)` - what Discord's own sticker button uses, and what fake-nitro patches - while
`sendMessage` builds an ordinary message from content and attachments and drops `sticker_ids`, so a
sticker handed to it arrives as an empty message and is refused.

- A real sticker now tries `sendStickers(channelId, [id], undefined, {})` first, with the id as a
  string, then the three `sendMessage` shapes as fallbacks.
- Every attempt logs itself: the id with its type and length, whether `sendStickers`, `sendMessage`
  and `_sendMessage` exist on the module, the payload's keys, "is not on this build" for a missing
  shape, "was refused: <message, code, status, retry after>" for a throw or a rejected promise, and
  "no sticker shape took it" before the link fallback.
- Everything from the 1.0.43 behaviour is here: the send-as setting (Links default, Real with
  fallback) and the hide-while-Discord-is-open switch.

## Identity

`plugin.jar` is a real Kotlin compile under this plugin's own identity: package
`com.z3em99.bubblestest`, entry class `com.z3em99.bubblestest.BubblesTest`, plugin field
`bubblesTest`, every native method under `com.z3em99.bubbles-test`. It is the same Kotlin as
chat-bubbles 1.0.43 - the two files differ only in those names.

## Building

    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client
    ./gradlew :plugins:bubblestest:dexJar
