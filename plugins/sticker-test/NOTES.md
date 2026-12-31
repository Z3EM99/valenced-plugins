# Test (com.z3em99.sticker-test)

## What 1.0.12 adds over 1.0.11

The last test build.

- **"Text box text" starts at 100, not 0.** On the light box that row wants black, and the scale now
  runs white at 0 to black at 100, so 0 was handing back white.
- **The first push no longer carries an empty chat.** At start the store holds no messages until the
  history asked for arrives, so the first push carried none and the panel could open on nothing for
  a tick. That push is skipped; the history lands as a message event, which pushes the real chat.

## What 1.0.11 adds over 1.0.10

The colour slider's scale, and the phone's cost.

- **The slider is a two-sided scale.** 50 is the colour itself; below 50 it moves towards white and
  above 50 towards black, so each side of the middle moves away from it its own way. The wheel's
  palette follows the same scale as he drags, and the words over the ends are the right way round
  now: "Brightness" over the left end, "Darkness" over the right.
- **The repaint tick stopped redrawing the panel.** It used to invalidate the whole message list and
  the whole grid twenty-five times a second while any animation was running, which redrew every
  visible row - avatars, glass backgrounds and all - for one moving emoji. It now invalidates only
  the rows that hold a moving picture, and it runs at 60ms instead of 40.
- **A push is read off the client's thread.** Reading a hundred messages out of JSON and building
  the row signature used to happen on the thread the client called the plugin on, which is Discord's
  own. It happens on one background thread now, in arrival order, and only the UI step is posted
  back. A payload identical to the last one is not read at all.
- **Picker tiles are decoded small.** A tile is drawn at about 44dp, so its frames are decoded at 80
  pixels and at most 32 of them instead of 160 pixels and 60 frames: a quarter of the bitmap and of
  the decode work, on tiles that mostly scroll past. What it gives up: a tile that is enlarged on a
  very large screen is a little softer.
- **A cost line every half minute** in the log: pushes read (average and worst), repeats skipped,
  animations moving, pictures decoded, panel open or closed. That is how the next report of "the
  phone is heavy" can be pinned to a number.

## What 1.0.10 adds over 1.0.9

- **A message sent from the panel is drawn once.** Discord's copy and the panel's own copy were two
  rows built by two different paths - the local one as a small picture, the stored one as the row it
  should be - and the echo was recognised by the phone's clock, so a phone whose clock is half a
  minute off never matched them. The echo is now matched by the id the send resolved with, and
  failing that by the chat's own order: anything newer than the newest message the store held at
  send time is the echo. The local row is not added at all once the store holds the message, and the
  same message held twice is drawn once.
- **The brightness slider reads left to right and both ends are named.** The app follows the phone's
  language, and an Arabic layout mirrors a slider, which is why its ends were the wrong way round:
  dragging left darkened the colour. The slider is pinned left to right now, 0 is the colour as
  bright as it goes, 100 is black, and "Darkness" and "Brightness" sit over the two ends.
- **The slider remembers.** The brightness a colour was last taken at comes back with the colour and
  is stored per row, so a colour reopens where he left it instead of at 50.
- **A still webp is a still picture.** The decoder's own answer decides it now: only an
  AnimatedImageDrawable is treated as an animation, so a one-frame webp no longer takes an animation
  slot or says "animation drawable BitmapDrawable" in the log.
- **The switch has one home.** It lives in the script's settings; the native half keeps the value the
  script last gave it and writes no file of its own, so "saved switch: off / stored switch: true"
  cannot happen. The script tells the native half the switch at start and after the settings land,
  and a native switch change with no scope says so in the log instead of returning silently.

## What 1.0.9 adds over 1.0.8

The colour wheel and the unread count, from the 1.0.8 log and his voice note.

- **The darkness is applied once.** The wheel used to take its brightness from the colour he already
  had, so a colour that had been darkened once came back darker on every visit, and `#070700
  (darkness 0)` was the end of that road: a wheel that could no longer show a bright colour, opening
  on black. The wheel is now a full-brightness palette; the slider is the only thing that takes the
  colour towards black, it repaints the palette as he drags, and it is applied once, on Use. At 0 the
  colour he picked comes back at full brightness, at 100 it is black, and the swatch beside the wheel
  shows the same colour the wheel does.
- **Use now reaches the setting.** Two things could swallow the colour. On the native side, a tap on
  the scrim that landed after Use wrote over the colour Use had just handed over, which made Use
  behave exactly like Cancel; a wheel now clears any old answer when it opens and closing never
  touches one. On the script side the wait for the colour lived in an effect that was torn down and
  rebuilt on every re-render of the settings page, so a colour that arrived in that gap was read off
  the native side and dropped; the wait now lives outside the page and the answer is read from a ref.
- **Cancel changes nothing and hands nothing over.** It used to leave an empty string where the
  colour goes, and the script read that back as a picked colour with nothing in it. Cancel now leaves
  nothing to take, and the page asks the new `colorWheelOpen` method whether the wheel is gone.
- **The unread count is Discord's read state and nothing else**: `ReadStateStore.getReadState(id)
  .lastMessageId` - the messages newer than that id are the count, so a chat he has read counts
  zero. It used to fall back to counting every message the plugin had not seen before, which put
  eighteen on a chat he had read; that fallback is gone. When a client answers with the count itself
  (`ReadStateStore.getUnreadCount(id)`) it is used only if there is no marker, and when there is
  neither the count is zero rather than invented. The log line now names the source.

## What 1.0.8 adds over 1.0.7

The two things his 1.0.7 log left open.

- **Every sticker on screen moves, not the first eight.** The picker had a flat budget of eight
  moving tiles, handed out in the order the rows were built and never given back, so the eighth tile
  onwards stood still and the log filled with `gif waiting ... (already 8 moving)`. The budget now
  follows the grid: `loadVisibleTiles` runs on every scroll step, starts the animation for a tile
  whose row is on screen or one row either side of it, and stops the ones that scroll away so their
  slot goes to the tiles coming up. The tile budget is 12 and messages keep their own 24, so a
  screenful of tiles cannot starve the message he is reading.
- **The darkness slider repaints the wheel as he drags it.** The wheel's colours were built once, at
  full brightness, and the slider only changed the small swatch, so it never looked like it was
  doing anything. `ColorWheelView.setDarkness` now lays a black wash of the slider's strength over
  the palette on every draw, which is the same as taking every colour in the wheel down by that
  much, and the seek bar calls it on every progress change, not on release. The wheel and the swatch
  therefore always show the colour Use will give him.

## What 1.0.7 adds over 1.0.6

The picker's tiles decoded and started, and stood still: the repaint fix had reached the message rows
only. An ImageView gives the drawable it holds a callback, but the animation inside `Framed` is a
second drawable and nothing gave that one a callback, so its frames went nowhere.

- Every place that puts an animated drawable on an ImageView - a message's pictures and the picker's
  tiles - now hands the view down to the animation inside it (`Attachable.attach`).
- The repaint tick covers the picker as well as the message list, and it is started when the grid
  fills, not only when the chat rebuilds.

A sticker that decodes as a still picture is a still sticker, not a failure: the log says
`still <w>x<h>` for those and nothing else.

## What 1.0.6 adds over 1.0.5

Two things about the colour wheel, and they apply to every colour row because there is one wheel:
every row in the panel designer opens the same native window (`openColorWheel`), so a change there
reaches all of them at once.

- **A darkness slider beside Cancel**, 0 to 100, with a small swatch showing what the colour will
  come out as. It starts at 50 everywhere and at 0 for "Text box text", and the wheel no longer
  closes the moment a colour is tapped: he taps a colour, drags the slider, then presses **Use**.
  Cancel still closes without changing anything.
- **A tap outside closes the wheel.** The window is now a full-screen scrim with the card in the
  middle; a tap that is not on the card is a tap outside, and it closes the wheel the same way
  Cancel does. The scrim also dims the app behind it, so the wheel reads as a popup.

## What 1.0.5 adds over 1.0.4

The message box was white with white text, so its own hint could not be read. The box's colour and
the text in it were set independently, and the default box is white.

- `PanelStyle.fieldText`: the colour of the box's own text, and a "Text box text" row in the panel
  designer to pick it. Every theme preset carries one (dark ink on the light and glass boxes, light
  ink on the dark ones), and the settings preview uses it too.
- When no colour has been chosen the panel works one out from the box's own colour: dark ink on a
  light box, light ink on a dark one, with a translucent box read against the panel behind it. The
  hint is the same ink at half strength.

## What 1.0.4 adds over 1.0.3

The instrumented log answered it: the GIF decoded, the drawable started, and nothing moved. Three
things, in the order they showed up.

- **Nothing repainted.** An animated drawable repaints itself through its own `Drawable.Callback`,
  and nothing gives a span's drawable one, so the frames ran and the row kept the first one. The
  wrappers now hand the row down to the animation inside (`Attachable.attach`), and the panel also
  repaints its list while anything is moving, as a net under that.
- **The cap was spent before the message he was reading.** Eight animations at once, asked for by
  every animated emoji in the chat, and the rest waited forever. The room is 24 now, and a waiting
  animation is put in line and given the next free slot instead of being dropped.
- **Animated WebP was a still.** A 183KB 48x34 webp is an animation, and `BitmapFactory` gives one
  frame of it. The framework's decoder is now asked for any GIF or WebP (a RIFF file), and only an
  actual `AnimatedImageDrawable` is used; a still webp stays on the cheaper bitmap path.


- **A sticker showed twice in the panel.** He sent one and the chat had one, the panel had two: the
  copy shown while the send settled was never recognised as the same message when Discord's echo
  arrived, because a sticker comes back with no text. The echo is now recognised by the sticker's id
  (in the message's sticker list or in a picture url) and by an emoji's id, and only for a message
  from around the time it was sent, so the same sticker sent an hour ago cannot hide the new one.
- **An emoji now goes into the message he is writing**, not straight out: tapping an emoji tile puts
  it in the field at the cursor, brings the keyboard up and closes the picker, so it can be sent
  with words around it. A sticker still sends on the tap. The field draws the picked emoji as its
  picture (`EMOJI_LINK`), so the line does not read as markup.
- **The picker's tiles move too**, out of a budget of their own (8 tiles), so a grid of 2485 emoji
  can never take the animation away from a message (24).

## What 1.0.3 adds over 1.0.2

The animated emoji still stood still and the log could not say why, so the picture path now says
what happened to every url, once each, in the same log he copies:

- `emoji <id>.<ext>: animated drawable | still bitmap | asked for at <n>px` - what the line did with
  an emoji, and the size it was drawn at. The extension in the url is the animation test.
- `picture <id>.<ext>: <n> bytes, apng=<bool> gif=<bool>` - what came back from the CDN.
- `picture <id>.<ext>: apng opened, <n> frames <w>x<h>` / `gif drawable <class>` / `still <w>x<h>` /
  `nothing decoded` / `download failed` - what the decoder made of it.
- `gif started: <id>.<ext>` / `gif did not start: <id>.<ext> (<error>)` / `animation started:
  <id>.<ext>, <n> frames` - whether the drawable was actually started.
- `animation waiting: ... (already <n> moving)` when the eight-at-once cap holds one back.

Nothing else changed: the GIF path, the search-box focus fix and the send link are as 1.0.2 left
them.

## What 1.0.1 adds over 1.0.0

Two things he hit on the phone.

- **An animated emoji did not move.** The URL was right - an animated emoji is asked for as `.gif` -
  but the line was drawn as an `ImageSpan` over a `Bitmap`, which is one frame, and the animation
  decoder was only wired into a message's pictures, never into the text. A GIF is now decoded with
  the platform's own `ImageDecoder` (API 28 and up, in `Gif`/`Framed`, loaded only on those phones)
  and drawn as the span's drawable, with the row set as the drawable's callback so every frame
  repaints the text it sits in. `Sized` keeps it at the size the panel draws emoji at.
- **Tapping the picker's search box closed the keyboard.** The panel takes window focus only while
  he types, and `takeKeyboard()` always gave it to the message field: the search box asked, the
  message field grabbed the focus, the search box reported losing it, and the panel handed the
  window back to the app. The panel now remembers which field asked (`keyboardTarget`), gives the
  keyboard to that one, and only gives the window back when no field in the panel is holding focus.

A copy of Floating Bubbles 1.0.50 under its own id, so the sticker work can be tried on a phone
before anything in the real plugin changes. Same bubble, same panel, same settings page; the only
difference from 1.0.50 is the id, the name and the package. The work it carries is described below,
and `plugins/chat-bubbles/NOTES.md` has the same entry for the real plugin.

Nothing here is meant to stay: when the sticker work has been tried and is wanted, it moves to
Floating Bubbles and this plugin is removed.

## What this build adds over 1.0.49

A sticker picked in the panel reached the chat as a blank row: the picture was drawn under the line,
but the line itself was empty, and on a build that hands the stickers over as a collection there was
no picture either. The sticker is now the row, and it moves.

- `js/chat.ts`: a message's stickers are read through `toList`, so a collection, a map and an array
  all draw; a row whose only content is a picture keeps its place in the push instead of being
  dropped, and carries no line of its own.
- `Apng.kt` (new, plain Kotlin): Android cannot play an APNG - Skia's PNG codec reads the first frame
  and stops, and `ImageDecoder` only animates GIF and WebP - so the frames are walked here: chunks,
  inflate, the five row filters, blend and dispose, then one strip of frames at 160px, at most 60 of
  them. `check/ApngCheck.kt` runs it on a plain JVM.
- `Motions.kt` (new): the strip decoded once per url into an LRU store, and a drawable that draws the
  frame the clock says is showing, so a row rebuilt by the next push carries on rather than starting
  again. Eight stickers move at once at most; the rest stand on their first frame.
- `ChatBubblesPlugin.kt`: `addPictures` holds the picture's place with a quiet tile until it lands (a
  message that is only a sticker is never a blank line again), draws the animation when there is one,
  logs the first failure of a picture by host, and leaves the body line out of a row that has no text.
  `Pictures` gained `bytes()` (the file undecoded, for the animation) and `put()`.
- `harness/run.mjs`: a sticker held in a collection is drawn, and a message that is only a sticker is
  not dropped.

Verified on this machine, not on a phone: `node harness/run.mjs` passes, the whole Kotlin source
type-checks against `android.jar`, and the decoder's frames match an independent APNG decoder
(Pillow) frame for frame on four real stickers from Discord's CDN - mean difference under 1.5 of
255. The jar is not built here and nothing is published.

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
