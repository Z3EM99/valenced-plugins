# Sticker Size Test (com.z3em99.sticker-size-test)

A throwaway test build of Floating Bubbles (`com.z3em99.chat-bubbles`), made to try two size
sliders for the picker before they go into the real plugin. It is the real plugin's code with its
own id, its own package and its own entry class, so it installs beside Floating Bubbles and changes
nothing in it.

## What it adds

The picker (the Emojis / Stickers sheet in the panel) gets two sizes of its own, each with a slider
on the panel designer page, under **Message size**, in this order: Message size, Sticker size, Emoji
size. Each slider shows its number, in dp, and each is stored under its own key, so moving one never
moves the other.

- **Sticker size** - how big a tile is on the Stickers tab.
- **Emoji size** - how big a tile is on the Emojis tab.

Both run 24 to 64 and both start at 34, which is the size the grid has always been drawn at: a
slider nobody has touched leaves the picker exactly as it was. A live preview of the two rows sits at
the top of the same card, drawn at the numbers themselves.

A tile is as tall as its size and takes an equal share of the panel's width, so the number of tiles
on a line follows the size (`pickerColumns` in `PickerLogic.kt`): 34dp is the six columns it ships
at, 48dp is five, 64dp is four, and a line never holds fewer than three. The grid's scroller is two
rows of the current size, so a taller tile is not cut off. A tile's picture keeps the same share of
it, an emoji is asked of the CDN at the nearest size at or above the tile, and a sticker's frames are
decoded at half the tile's pixels (a decoded sticker is drawn at twice that).

Nothing logs what is typed: the picker's search box is read to filter the grid and is never written
to the log, and neither slider logs a value the user typed anywhere.

## What was checked here

- `node build.mjs` (esbuild), `node harness/run.mjs`: the script bundle builds and every harness
  check passes under the new id.
- `check/PickerCheck.kt`: the column and picture-size arithmetic on a plain JVM - the default size
  gives the six columns it ships at, a bigger tile never gets more, a sticker url does not follow the
  size, an emoji url does.
- Kotlin compiled with kotlinc against `android.jar` and dexed with d8 (`--min-api 24`): the dex
  carries `com.z3em99.stickersizetest.StickerSizeTestPlugin`, the 24 native method ids under
  `com.z3em99.sticker-size-test`, and no name from the real plugin.

## Build

    ESBUILD_MODULE=<esbuild>/lib/main.js node build.mjs
    kotlinc -nowarn -cp android.jar src/main/kotlin/com/z3em99/stickersizetest/*.kt <valenced-stubs> -d classes
    java -cp r8.jar com.android.tools.r8.D8 --min-api 24 --lib android.jar --output plugin.jar $(find classes -name '*.class')
    zip -X com.z3em99.sticker-size-test@<version>.zip index.js manifest.json plugin.jar
