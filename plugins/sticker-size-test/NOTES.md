# Floating Bubbles (Test) - com.z3em99.sticker-size-test

A full copy of Floating Bubbles (`com.z3em99.chat-bubbles`, 1.0.50) under its own id, made to try
two size sliders for the picker and a fix for the permission row before either goes into the real
plugin. Everything the real plugin does is here - the bubble, the panel, the picker, the designer,
the DM list, the reply path - with its own id, package and entry class, so it installs beside
Floating Bubbles and changes nothing in it. The only things that differ are the id, the name shown in
the plugins list ("Floating Bubbles (Test)") and the two changes below.

## What it changes

### 1. Two sizes for the picker

The picker (the Emojis / Stickers sheet in the panel) gets two sizes of its own, each with a slider
on the panel designer page, under **Message size**, in this order: Message size, Sticker size, Emoji
size. Each slider shows its number, in dp, and each is stored under its own key, so moving one never
moves the other.

- **Sticker size** - how big a tile is on the Stickers tab.
- **Emoji size** - how big a tile is on the Emojis tab.

Both run 24 to 64 and both start at 34, which is the size the grid has always been drawn at: a
slider nobody has touched leaves the picker exactly as it was. There is no preview row: the sliders
show their numbers and nothing else.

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

### 2. The "Display over other apps" row opens the screen

It used to start `ACTION_MANAGE_OVERLAY_PERMISSION` from the application context with a new task on
it, and on his phone nothing opened. Now, in order: the activity that is on screen with the package's
own overlay screen (no new task), the activity with the plain overlay list, the application context
with a new task on the package's screen, the application context with the list, and last the app's
own details page (`ACTION_APPLICATION_DETAILS_SETTINGS`), which is where the same switch lives one tap
in. An intent nothing answers is skipped without a start. If a start returns and this app still holds
the window 1.2 s later, nothing appeared, so the details page is opened. The package name is read off
the running context, never hard-coded. Every attempt writes one line saying which context and which
intent, so a log that comes back still refused says why.

The settings page also re-reads the permission when the app comes back to the foreground
(`AppState` change to `active`), so the row stops saying Not allowed once he grants it.
