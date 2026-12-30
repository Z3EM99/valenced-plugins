# Test (com.z3em99.test-bubbles)

A copy of Floating Bubbles (`com.z3em99.chat-bubbles` 1.0.40) under its own plugin id, with server
stickers and emojis drawn in the panel. Same bubble, same panel, same settings page; the only
additions are `js/expressions.ts` and the places in `js/chat.ts` that call it.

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

Checked in the built dex: the entry class `Lcom/z3em99/testbubbles/TestBubblesPlugin;` is present, the 21 method
names under `com.z3em99.test-bubbles.` are the same set 1.0.0 carried, and there is no `chatbubbles` or
`chat-bubbles` string anywhere in the file.

The script asks for `com.z3em99.test-bubbles.toast`, which no jar has ever registered, 1.0.40 included. That call has
always been a no-op and is left as it was.

## 1.0.2: the picker

A smiley button sits between the message field and Send, and opens a card above the field row: a search box, the
Emojis / Stickers switch, a six-across grid of the server's own emoji and stickers, and a "tap to send" line under it.
The card takes its room from the message list above it, the way the approved drawing has it, and slides up into
place when it opens. A tile sends at once, with no draft step, and the sheet closes on the way out.

Each tile is `{id, name, guild, picture, send}` - the picture to draw, and the exact text a tap sends, in the shape an
account without Nitro has to use:

- emoji: `[name](https://cdn.discordapp.com/emojis/<id>.webp?size=48&name=<name>)`
- sticker: `https://media.discordapp.net/stickers/<id>.<png|gif>?size=160`

Those are the same two shapes `expressions.ts` reads back out of a message, so a tap sends exactly what the panel
already knows how to draw and what Discord shows. Lottie stickers are left out (nothing still to draw) and an
unavailable sticker is left out.

## 1.0.3: every server, stickers that answer, a close X, and a server filter

- **Stickers.** His log said "0 stickers": the store probe missed. The sticker store is now a chain - StickersStore,
  StickerStore, GuildStickersStore, StickerPacksStore, each asked for getAllGuildStickers, getGuildStickers,
  getAllStickers, getStickers - then each guild's own `stickers` list. Whatever answers is flattened, because the
  answer may be a flat map, a map of guilds to maps, or an array. When nothing answers, the log names every source
  it tried.
- **Servers.** The filter list comes from GuildStore, so every server he is in is there with a count, including the
  ones with no emoji.
- **Close X.** An X beside the search box closes the card, and a tap on the messages closes it too.
- **Server filter.** A sideways-scrolling row under the pill: All, then one chip per server with its count.
- **Pictures.** Both picture loaders now read the whole body and decode from memory, send a browser User-Agent and
  `Accept-Encoding: identity`, check the response code and log it, and wait 15s per read instead of 8s. That is what
  his own avatar was failing on: decoding straight off the socket threw "unexpected end of stream" on a healthy link.

The selection logic lives in `PickerLogic.kt`, apart from the Android classes, and `check/PickerLogicCheck.kt` runs it
on a plain JVM.

## 1.0.4: the picker off the poll, and every server read properly

**The lag.** 1.0.3 built the whole picker - 240 emoji and 120 stickers, each a picture and a send string, sorted -
inside `pushChatToNative`, which runs on the three second chat poll, and then put all of it in the JSON handed over the
bridge. Every three seconds the script rebuilt forty-five servers' worth of lists and pushed them across, for a picker
nobody had opened, on a bridge whose handover takes seconds. The lists are now built only when the picker asks:

- the native half keeps a `pickerRequest` counter and bumps it when the picker opens while its lists are empty or
  older than five minutes (`PICKER_TTL_MS`);
- the script reads that counter out of the `state` call it already makes every tick, so the ask costs nothing extra
  on the bridge;
- when the counter moves, the script builds the lists once and sends them on their own small push marked
  `pickerOnly`, which the native half takes without touching the chat or rebuilding the rows;
- the chat push carries no picker data at all any more, so the poll is back to what 1.0.1 pushed.

**The missing emoji.** A guild's emoji and stickers are read from the guild object first (`guild.emojis`,
`guild.stickers`), then from `EmojiStore.getGuilds()` and the sticker store. The store only holds the guilds whose data
is already cached, which is why servers came back empty and the ones that filled were incomplete. Caps raised to 800
emoji and 400 stickers, and the log prints the totals found rather than the totals kept. While the script has not
answered yet the grid says "Loading from your servers…" instead of claiming the servers are empty.

**Picture loading.** Tiles no longer fetch their picture when the grid is built - a server with two hundred emoji
would ask the network for all of them at once. Each tile keeps the url it wants, and `loadVisibleTiles()` fetches the
rows on screen (plus one either side) when the grid is filled and on every scroll.

## 1.0.5: grouped by server, chips with pictures, and a picker that fills in fast

- **Chips** list only servers that have something in the tab on screen, so the sticker row is not
  full of servers with no stickers. All stays first, and each chip carries the server's picture, its
  name and its count. A server with no picture draws its initial in the same circle, so the row does
  not jump.
- **The grid** is grouped by server in the All view: a small header per server (picture, name,
  count) and then its six-across rows. A server he has narrowed to has no header, and the search and
  the chip filter work across the groups.
- **Speed.** The card fills in almost at once now, in three ways:
  - one tab at a time: the Stickers tab is not built until it is opened, and is kept after that;
  - sent in batches as each server is read, so the first tiles land while the rest are still being
    collected, with a "Loading the rest…" row at the bottom until the last batch;
  - a tile is a tuple - server, id, name, one flag - and the native half builds the picture url and
    the send text when it draws or taps that tile. Building those strings for every emoji in every
    server was most of the payload and none of it was needed for a tile nobody had scrolled to.
- The ask is now answered from both poll ticks, so the card fills within a second of opening rather
  than waiting up to three.
- Per-server caps of 80 emoji and 40 stickers keep one huge server from filling the grid, and the
  native side keeps at most 2000 emoji and 1000 stickers per tab.
- The card is trimmed a little (smaller paddings, a 68dp grid window) to leave the message list room
  above it, since the panel is a fixed height.

## 1.0.6: pictures that arrive, and server icons that load

- **The loader** is a bounded pool of six workers (`BoundedPool`), so a screenful of tiles arrives
  together and two hundred of them never open two hundred connections. It counts what is running,
  not what is queued, and remembers the highest it ever reached.
- **The cache** is an LRU store with a 24MB budget (`LruStore`), keyed by url, so a scroll back up, a
  tab switch or a second open draws what is already in hand. Emoji and server icons share it.
- **A failed url is remembered for a minute**, so a broken picture is not retried three times every
  time its row scrolls back into view.
- **A tile is never blank**: it draws a quiet rounded square at once, and the picture swaps in when it
  lands.
- **Server icons** are fetched the moment the card opens, before the tiles, because the chip row is
  the first thing he sees. `loadGuildIcon` now reports a failure once per url into the log, and the
  script reads the icon hash from `guild.icon` or `guild.iconHash`, builds the cdn url (`.gif` when
  the hash starts `a_`), and logs how many servers came with a picture and how many had no hash at
  all.

`BoundedPool` and `LruStore` are plain Kotlin with no Android in them, and `check/PickerLogicCheck.kt`
proves the pool never runs more than its limit, that a second pass over the same urls downloads
nothing, and that the store evicts past its budget.

## Building

    npm install esbuild
    node build.mjs        # writes js/index.js
    node harness/run.mjs  # drives the bundle against a fake client

## 1.0.7: why the tabs came up empty, and what now stops that

1.0.6 drew 0 tiles on both tabs from the same 45 servers that gave 1.0.5 2480 emoji and 886
stickers. The collection code is byte-identical between the two builds except the icon-hash line and
the counters (diff the two `js/chat.ts` and only `guildIcon` and the log line differ), so the code
was not doing anything new with the data: the stores answered in a shape the reads rejected, or they
were still empty when the tab was built.

Every read now takes any shape a store can answer in:

- `toList` reads an array, a Map, a collection (`values()` / `forEach`), or a plain object keyed by
  id. A guild's own `emojis` and `stickers` go through it, so a collection is a list instead of
  nothing.
- `readEmojiStore` tries `EmojiStore`, `GuildEmojiStore` and `ExpressionStore`, folds whichever
  answers into one record keyed by guild id (so a Map store is looked up like an object one), and
  logs which store answered and what shape it answered in.
- `emojisOfGuild` returns the union of the guild's own emoji and the store's, de-duplicated by id,
  instead of the first non-empty one.
- `looksLikeSticker` accepts `format_type` or `formatType`, `guild_id` or `guildId`, and a sticker
  with only `tags`, `available` or `description`, so a camelCase build is not thrown away.
- A tab that draws nothing is read once more after 1.5s before the panel is told it is empty, which
  covers the first read of a session while the stores are still filling.
- Every read logs what each source gave: `emoji: on the guild N, in the store M, store
  EmojiStore.getGuilds object(...)`, or `stickers: StickersStore.getAllGuildStickers=886`. An empty
  tab then logs `the emojis tab is empty: guilds object(...), first guild emojis ...`, so a zero can
  never be silent again.

The harness now proves, against the fake client:

- the 1.0.5 numbers still come out: 2480 emoji and 886 stickers over 45 servers, both tabs;
- a collection-shaped guild `emojis`, a Map-shaped emoji store and camelCase sticker records all draw;
- a store that answers empty on the first read fills on the retry, and the log says it read again;
- an empty tab pushes one build and says why in the log he copies from the page;
- a tab that draws nothing while its store answered with data fails the run.

## 1.0.8: the store that enumerates nothing, and no waiting on a retry

1.0.7's log named it on his phone: `store EmojiStore.getGuilds object()` with `on the guild 0, in the
store 0`, and `first guild emojis none stickers none`. The store answers with an object that has no
enumerable keys at all, so walking it found no guilds; `store[guildId]` still hands back that guild's
`{ emojis: [...] }`, which is exactly what 1.0.5 read when it drew 2480 emoji.

- The emoji store is read by guild id first (`pickEmojiStore`, `emojisOfGuild`), the way 1.0.5 read
  it. The walked record stays as a fallback for builds that do enumerate. The log prints both
  counts: `emoji: on the guild 0, by guild id 2480, walked record 0, store EmojiStore.getGuilds
  object()`.
- The 1.5s re-read is gone. A tab draws what the store has at once; when it draws nothing it says so
  in one line and the next open reads the stores again. Nothing holds the first paint.

The harness proves a store whose guild entries are only reachable by id draws (three emoji, two
guilds), that a cold store draws nothing at once and is picked up by the next open in under a
second, and that the 1.0.5 fixture still gives 2480 emoji and 886 stickers over 45 servers.

## 1.0.9: nothing throws while the client is loading us

The client catches a throw out of a plugin's script while it is being evaluated, or in
preInit/init/start, and calls the plugin's own disable(): that writes ENABLED out of the active slot,
so the plugin is off on every reload and cold start until he turns it on by hand. That is the
"switched off after reload" he reported, and it is why it worked when he enabled it mid-session.

Nothing in the script can throw there now:

- Every client module binding is read inside its own try in the build (`build.mjs`), so a module
  that is missing, not up yet, or throwing on read leaves the name undefined instead of taking the
  script down while the client evaluates it.
- `start()` is a wrapper around `startOnce()`: a throw is logged and the start is tried again five
  times, 1.2s apart, and never propagates.
- `resolveSendPath()` and `subscribeToMessages()` are wrapped, and `resolveSendPath` reads the
  finders through `?? {}` so a missing namespace is a log line, not a throw.
- Every timer, every message event and the cleanup callback run through `guard()`, which catches a
  throw and a rejected promise and logs it.
- The settings page keeps its own error boundary.

The harness proves it: a hostile client whose `react`, `stores`, `actions`, `components` and
`bridge` throw on read and whose `discord.utils` is missing entirely, the script still evaluates,
starts, runs its ticks and cleans up, with no throw out of start and no unhandled rejection. A start
whose own body throws is logged and retried, not propagated. Everything from 1.0.8 is unchanged.

## 1.0.10: client modules are read when they are used, not when the script loads

1.0.9 stopped anything from throwing at load, but the module bindings were still read once, at load,
into consts. The client evaluates the script before its own modules are up - react's jsx runtime is
an `export let` that stays undefined until Discord's jsx runtime module is found - so each of those
consts froze whatever was there at that instant: undefined, for the life of the plugin. That is what
would leave the settings page or the picker drawing nothing while the plugin itself looked enabled.

- Every client export is now a lazy token (`build.mjs`, `lazyExport`): a function-shaped proxy that
  forwards calls, construction and property reads to whatever the client has at that moment, and
  binds a method it hands out to its owner once and caches it, so a component keeps its identity
  between renders.
- The jsx runtime is read when an element is drawn, and a lazy token used as an element type is
  resolved there, because a client component is a plain object (a forwardRef) on some builds and a
  function on others, and React has to get the real one.
- The settings page's styles are built on the first draw instead of at load, including
  `StyleSheet.hairlineWidth`, which is read at that point.

The harness proves it with a counting getter on the client object: zero reads while the script is
being evaluated, then the page and the picker work as before. Everything from 1.0.9 - the retrying
start, the guarded ticks, the picker fix - is unchanged.
