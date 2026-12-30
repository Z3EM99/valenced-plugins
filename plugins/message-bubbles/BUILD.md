# Message Bubbles: native (Kotlin) half and its build environment

## 1.2.65: the only-me scope, from the proven test copy

He tested test-message-bubbles 1.0.1 and the only-me scope works, so the same thing moves into the
real plugin and nothing else changes.

| File | Size | sha256 |
|---|---|---|
| `com.z3em99.message-bubbles@1.2.65.zip` | 591,195 B | `14f0a0cf88818d511591a13c99965c01e665c53f1e2195ae4b932fe268beaacd` |
| `js/index.js` | 420,433 B | `b34727ed722679a3ee102400d095f9e225ab735315b55c05a9a2efb122e63810` |
| `manifest.json` (1.2.65) | 548 B | `992ffcd2044da02d06c54954a9da780b51cc2ee58c038ac282d11ca2f8c17034` |
| `plugin.jar` | 313,600 B | `26bbfef5b4dae98b2ce0d4607fd735a3fb549e930306cb639156a17b7b54fcc1` |

The bundle is 1.2.64's with three additions and the version fallback: `textScope:"mine"` in the
defaults, `textScope` on the style payload, and the "Applies to" row in the Custom Text Color sheet.
A chunk diff against 1.2.64 shows exactly those four places and nothing else. The hardening the test
copy's bundle carried (three lazy `borderTopWidth` getters and the start wrapper) is deliberately
left out, so the bundle is 1.2.64 plus the scope.

The jar is the 1.2.64 jar plus `TextScope.kt` and one behaviour fix: the scope asks authorship
through `isOwn` (the row's author id against `meId` or the native user id) instead of `isMine`,
which answers "which bubble colour" and returned false for every row whenever both bubbles share
one colour - which is every install that never set a second colour, and it made "My messages only"
paint nothing. A new `textIsOwn(text)` resolves the text view's own row, so a recycled view cannot
be painted on the previous row's answer.


Built and verified on this machine on Dec 29, 2026. Nothing was pushed anywhere.

## 1.2.64: the alignment rows come off

Mine and Others are gone from the settings page, at his request: alignment is stock Discord's, every message on the
left. The two rows and the Left/Right options list that fed them are the only things removed; the jar is untouched.

| File | Size | sha256 |
|---|---|---|
| `js/index.js` | 419,968 B | `a831c7c049a1911a7d9535983cd9d4e1230e03ac235f39d8aa34c7d5f68e2633` |
| `manifest.json` (1.2.64) | 548 B | `f4987d46fe0c1e28168ff05732073cdbc0454dd7eb2d489c177f2daa69a10e48` |
| `message-bubbles-1.2.63-plugin.jar` (unchanged, ships as 1.2.64's) | 312,731 B | `ba7e4982a76b610d435429c9f55445d0d05ddc9f2f688499910f0fdb9ecc28e8` |

Against 1.2.63 the prettified bundle differs in exactly three places: the `xe` options array (Left / Right) is gone,
the two row elements are gone, and the version fallback reads 1.2.64. The Chats row stays and now sits first in that
group. The payload still carries `alignMine` / `alignOthers` at their defaults because nothing else was to change,
and the jar ignores both.

## 1.2.63: the test plugin's settings, moved into the real plugin

The JS half is now the test plugin 1.0.17 bundle, carried under this plugin's identity. The native jar is unchanged -
byte for byte the same file as 1.2.62's.

| File | Size | sha256 |
|---|---|---|
| `message-bubbles-1.2.63-plugin.jar` (same bytes as 1.2.62's) | 312,731 B | `ba7e4982a76b610d435429c9f55445d0d05ddc9f2f688499910f0fdb9ecc28e8` |
| `js/index.js` | 420,643 B | `70152c7c9b5bf26e11d592fd2a4ff96c974cd542ada2213e4e0582f7b60584aa` |
| `manifest.json` (1.2.63) | 548 B | `bab45d10288de7bd636b4ef36c851876c75983e6014968326054e86d8dabdd44` |

The JS is the published `com.z3em99.test@1.0.17` `index.js` (420,522 B, sha256
`746ba3ce0a585994032c4710911499d6c4f5e11461a86216fe67d2f015455a0a`) with eleven
identity edits and nothing else. Diffing the prettified old and new bundles shows exactly those eleven lines:
five native/log names (`com.z3em99.test.` -> `com.z3em99.message-bubbles.`), two page titles (`test` ->
`Message Bubbles`), two sheet back rows (`<  test` -> `<  Message Bubbles`), the empty-log line, the start log line,
and the version fallback `1.0.17` -> `1.2.63`. No code, no style, no layout, no default value changed.

The page it draws is the test plugin's page: the real plugin's own rows (bubble colour and presets, bubble picture,
fill transparency, radius, border width, border colour, border transparency, padding, images, stickers and emojis,
styles, copy log) plus Mine / Others alignment, a Chats row (DMs only / Servers only / Both), Country flags with the
251-flag picker, and Custom Text Color with a gradient toggle, From / To swatches, a colour wheel and quick swatches.

Nothing from the real plugin's page is dropped: the test page is the real page plus four rows, and the only strings
that change are the ones that said `test`.

Settings carry over. Both bundles read and write the host's `jsonStorage` with no key of their own, so the store is
the plugin's, not the version's - the same reason his settings survived 1.2.60 -> 1.2.62. The test's defaults are the
real plugin's defaults plus five keys (`flag`, `textFrom`, `textTo`, `alignMine`, `alignOthers`), so every value he
has now (colour, gradient end, radius, padding, border, picture, media toggles, chats) loads as it is, and only the
new rows start empty. The test plugin's own store (`com.z3em99.test`) is a different store and does not come across:
whatever he picked there, including a country, is not carried into this one.

Two rows on the page do nothing on this jar. Mine and Others are sent as `alignMine` / `alignOthers` and the jar
parses and echoes them in the status line but lays every message out on the left, so changing them moves nothing.
Max width has no row in either page and is always sent as 0. Country flags, Custom Text Color (a paint shader, still
no `setTextColor` anywhere), and the Chats scope are all honoured by the jar.

## 1.2.62: the test plugin's approach, ported in

The live native half is now the one that was proven on his phone as `com.z3em99.test` 1.0.17, under this plugin's own
id and class. The JS half is untouched: the jar registers the same five methods it always has (`setStyle`, `clear`,
`mineMode`, `status`, `noteRows`) under `com.z3em99.message-bubbles`.

| File | Size | sha256 |
|---|---|---|
| `message-bubbles-1.2.62-plugin.jar` (current) | 312,731 B | `ba7e4982a76b610d435429c9f55445d0d05ddc9f2f688499910f0fdb9ecc28e8` |

What it replaces: dressing at bind plus the body hooks plus a one-shot pre-draw retry plus a sweep every 400 ms, with
dressing at `TextView.onMeasure` - one hook, one moment. The mine/others placement machinery (translation, gravity
switching, the width cap and its narrowing) is gone: every message lays out on the left, the way stock Discord does.

What is kept: a light sweep. Six passes, 250 ms apart, over the activity's view tree after start, dressing any body
view whose row is not dressed for its message yet. That is what covers a screen that was already laid out when the
plugin started or was toggled on - the rows the old sweep existed for. It stops by itself; nothing keeps running.

Everything of his is carried over: colours, mine colour and mine gradient, other/mine gradients, fill angle, picture
fill, patterns and the country bands, the 251 bundled flags, stroke, radius, padding and the one-time padding write.
Text colour is still never written by this half.

Keys the jar now accepts that the current JS does not send yet, all off until it does: `flag` (two-letter code) or
`country`, `chats` (`dms` / `servers` / `both`), `maxWidth` (fraction of the row), `textGradient` (`{from,to}` or
null). `alignMine` / `alignOthers` are still accepted and no longer decide anything.

The 0.47.0 source is preserved at `src-0.47.0/` and still rebuilds byte for byte; `src/` is the ported half.

## Artifacts

**The jar in use is 0.47.0.** 0.48.0 (authorship and store status line) and 0.49.0 (two whole profiles plus role
colours from a map) were built for a direction the user then reverted on Dec 29: back to 1.2.60, no profiles, no role
map, no role colours. Neither was ever shipped. Their sections below are kept as reference for a later attempt, not as
the current jar. The source tree is restored to 0.47.0 and rebuilding it reproduces
`a2c7353c1a4eb077dc865374f13cc5081f03264828a96b59730a68cb05975cb9` byte for byte.

| File | Size | sha256 |
|---|---|---|
| `message-bubbles-0.47.0-plugin.jar` (current - shipped in 1.2.60 and later) | 67,408 B | `a2c7353c1a4eb077dc865374f13cc5081f03264828a96b59730a68cb05975cb9` |
| `message-bubbles-0.49.0-plugin.jar` (built, NOT used - direction reverted) | 73,077 B | `36ba192ad473949d07d64d322a890b3a2ec2ea2b6e418a99ef56ea44d4195dec` |
| `message-bubbles-0.48.0-plugin.jar` (built, NOT used - status line only) | 68,352 B | `584799fdb2056b770f7910e0a753dc1f2644b408f5aba4bcd5c07ad216011833` |
| `message-bubbles-0.46.0-plugin.jar` | 66,452 B | `42116f721ea588fabf8fa55c76e2499dfb287f2cf3e9b8dd1fcb3a136a786507` |
| `message-bubbles-0.45.0-plugin.jar` | 64,977 B | `01ce8d5e23e206b1fb947a539ccb0d813ee8df8144d864f7b39dcb8eef534909` |
| `message-bubbles-0.44.0-plugin.jar` | 62,810 B | `f690cf6427e6791e17d75a0fc81fd18649f64c106ee42934cc4c51fece151b19` |
| `message-bubbles-0.43.0-plugin.jar` | 61,960 B | `f6e8a8f2bc9a0596ad41cf94c56726651270f14018bc394e0408125d4aeeac32` |
| `message-bubbles-0.42.0-plugin.jar` | 61,273 B | `c717a5e7fc02b0061c2459043fccebe29bbaff529c8f109ec781d6dc8d549c25` |
| `message-bubbles-0.41.0-plugin.jar` | 61,105 B | `599de5bc043c98f800a94c1609ca778e0d61df7b28833fd1507a0336da6698bf` |
| `message-bubbles-0.40.0-plugin.jar` | 60,930 B | `08e5ca083598512b825b7bbd89e627baf9625a4e9fb65a6784be41e0892576e8` |
| `message-bubbles-0.39.0-plugin.jar` | 60,809 B | `efee5627539256560a6cb4fb76b760d1cd92d751ac3c30413af91a8e26d2f7a6` |
| `message-bubbles-0.37.0-plugin.jar` | 60,207 B | `6a07056b6256328df913e86e42ca75be74fa552d7e27211aa9a1486ca87dfec9` |
| `message-bubbles-0.36.0-plugin.jar` | 61,051 B | `0037751f676620edc2f60cc9d18a510e22866c2ade7f17f77ecae88f8bf7be66` |
| `message-bubbles-0.35.0-plugin.jar` | 60,257 B | `60dc99d2d7ae80338d627a154721be03b18171f42a520dd94147d045e7ebdbe1` |
| `message-bubbles-0.34.0-plugin.jar` | 59,448 B | `2a93a21a22680117f85f896bf4a4d27addb4d25394f31b4770a3e940f5e32057` |
| `message-bubbles-0.33.0-plugin.jar` | 58,009 B | `90d6cc1d6c022e53639c11be7cc163a8582a33f3d3f3c10d07e3b17ba7c5475d` |
| `message-bubbles-0.32.0-plugin.jar` | 57,203 B | `a2371e6185b515911266b080ac27919dc329bb643389766d4eec3d97bcb5a997` |
| `message-bubbles-0.31.0-plugin.jar` | 56,935 B | `fc9b33cc41ddaf7c0795063590711347b8b0b725c4fe18708dced3ea2fe7fb95` |
| `message-bubbles-0.30.0-plugin.jar` | 56,482 B | `5b4fb9c62fa1802ecf196b4d641864d1f5f49c4bb192f1c57b75096c9b447ae8` |
| `message-bubbles-0.29.0-plugin.jar` | 55,947 B | `5715c2151a8555e24a595f12eefeda6116731854d807e2f30b336ab3c5b2dae8` |
| `message-bubbles-0.28.0-plugin.jar` | 56,029 B | `7a0bee48cea51eda14f68c8e45993fa551a8d9425cc2ad8e12f06cc657c1690b` |
| `message-bubbles-0.27.0-plugin.jar` | 55,440 B | `b87a6bdc161b0fbc86c8aa209e5b1abb34dcbc9eddef95567bb4641eb21d8033` |
| `message-bubbles-0.26.0-plugin.jar` | 54,165 B | `dd7d4dbd46f2f4bbec12a7f99dfc1fdf0b51e20cfcc0a6ded16c84ae8a1fe5ca` |
| `message-bubbles-0.25.0-plugin.jar` | 54,057 B | `4336986ee47f022309a7a46bcf44fcb51b7906650e590bd1b8efb511fcd9a3a7` |
| `message-bubbles-0.24.0-plugin.jar` | 53,721 B | `4a88a3d0916aa4a1c4bba30a8fa2749605fd213397ae0701f99856d5447be614` |
| `message-bubbles-0.23.0-plugin.jar` | 52,538 B | `74a212966f211babbd8e41f954694d219a6c70324dbba73f38ea47bcf9424555` |
| `message-bubbles-0.22.0-plugin.jar` | 49,771 B | `5c673dafbd34d0b4282040abd5147b87445d0ae1c52fcaa780989331e060e3d5` |
| `message-bubbles-0.21.0-plugin.jar` | 43,661 B | `65e92edc1439288f676f20cb7dd4388ea23de11c6c4e1c6b0516401d24b871f7` |
| `message-bubbles-0.20.0-plugin.jar` | 42,934 B | `56e6ebfc22274a4b828d9d23083246e821e98625b635a1387908930dfd1fef0a` |
| `message-bubbles-0.19.0-plugin.jar` | 41,826 B | `56c09cfac43c62cfbf5096a446acd0b37d90bf42275b798acaad139efb10028c` |
| `message-bubbles-0.18.0-plugin.jar` | 41,353 B | `033b58a431bbf9d84037517f3e8d588e5f3387a0fdfea55f56d1765b4925f053` |
| `message-bubbles-0.17.0-plugin.jar` | 42,187 B | `090dd4685c5ff3d4fc3d6f9e288ec1be9a1f45fab815be5524127d281f6940d0` |
| `message-bubbles-0.16.0-plugin.jar` | 38,214 B | `2f68ec356d998c85c189989d1c5dd6cb14dbdbb6b083c4c3f7bd94ef65a2b969` |
| `message-bubbles-0.15.0-plugin.jar` | 37,495 B | `6b59b2346dd7e8d0a8c7518e3f4eaed8635fd804630d86ba0828d4c7d8796894` |
| `message-bubbles-0.14.0-plugin.jar` | 34,876 B | `102caacaee854d94a69e32af4bd410b70895117e907521007ae462fdde0e8a1f` |
| `message-bubbles-0.13.0-plugin.jar` (text colour handed back) | 29,026 B | `739fa45652c21b538b4fc5fd3756dd3198ab47818dbcf4596961dfc7ed7441bf` |
| `message-bubbles-0.12.0-plugin.jar` | 29,105 B | `9d1a4b9661ec48d3ba0ff331939d0f1799cffe3efad8285f47fc8238b2128673` |
| `message-bubbles-0.10.0-plugin.jar` | 26,172 B | `437ac926e3afb5ffc09b9b30c6c16861fc23c36558b124e6ec18c3c711a860b4` |
| `message-bubbles-0.9.0-plugin.jar` | 26,999 B | `f4aab0b14c07b851a1fd42fc9c2b80f9cb819447b932b085bad0b6dde3b20017` |
| `message-bubbles-0.8.0-plugin.jar` | 25,602 B | `2775686c81379609d20ddbb26293b7e74bda9dd3b966b6c6d28903b6082732d6` |
| `message-bubbles-0.7.0-plugin.jar` (avatarInside) | 28,613 B | `c3edbb59840deffcf9409196e80bb8e8bbf967fba26887e10760f1ab22cfd692` |
| `message-bubbles-0.6.0-plugin.jar` | 26,130 B | `735d4508e804151ba614ccc54618dbd96361c9b775e3c353f015991856eb2b4e` |
| `message-bubbles-0.5.1-plugin.jar` (0.5.0 + mineMode) | — | not kept |
| `message-bubbles-0.5.0-plugin.jar` | 24,568 B | `fd8bbd36c37fe233e1ea98be44aeb1c7dae904d9aec9849831be8e5588dffd08` |
| `message-bubbles-0.4.0-plugin.jar` | 21,802 B | `2864c9272dd0f9163f196d9313524dcca1a080c4f509117f841ee79f3c8868c8` |
| `message-bubbles-0.3.0-plugin.jar` | 20,762 B | `a21ad1ca2d49211e1c764c6924d8aaee4ae8fa9154707f99f23e02bffa2cf2ed` |
| `message-bubbles-0.2.0-plugin.jar` | 17,725 B | `f2babb412dbbef659de1b94634090a01e8d80206e96a68dc676e4e5978c08dde` |
| `message-bubbles-0.1.0-plugin.jar` (first build, drew the pill) | 12,960 B | `b6f7f631fc5dff390328a93d89c580cb7f7385ef20a7c25c8d9d41fd3c060b21` |
| `message-logger-1.0.1-plugin.jar` | 18,326 B | `eca2d1c91fdbb88501b73703fb356a2fbbd3501f4359ab914f52b8b0a84c5ad0` |

## 0.49.0: two whole profiles, and role colours from a map

The style gains three keys and every profile carries the full field set:

```
"mine":   { profile }        his own messages
"others": { profile }        everyone else
"roleColours": true|false    the master toggle
"roleMap": { "<authorId>": ["#RRGGBB", "#RRGGBB"] }

profile = color, gradient, fillAngle, pattern, patternColor, imageUrl, fill, radius,
          strokeColor, strokeWidth, padding, paddingY, textColor, textCustomColor
```

**A profile is whole or it does not exist.** `BubbleStyle.fromJson` requires every one of the fourteen keys
(`PROFILE_KEYS`); if any is missing the profile is refused as a whole and the flat fields draw that row instead. There
is no field-by-field merge anywhere, so a half-written profile cannot produce a bubble that is half one thing and half
another. `profiles[mine=ok|incomplete|missing others=... role=on|off map=<n>]` prints what actually arrived, which is
how a page that writes a partial profile gets caught in the first log instead of in a screenshot.

**Resolution, per row, first match wins** (`effective()` in `BubbleHooks`):

1. `roleColours` on and `roleMap` has this row's author: those colours are the fill. One colour is a flat fill, two or
   more are the stops in order at the profile's angle. A role fill is the whole fill, so `pattern` and `imageUrl` are
   cleared for that row - nothing under it, nothing over it, the same rule a picture already follows.
2. the profile for this row: `mine` when the author is the user, `others` when not.
3. the flat fields, exactly as before, so a style stored before this build keeps behaving the way it did.

Counters: `mineHits`, `otherHits`, `misses` (a profile was sent but this row's side has none), `roleHits`.

**Authorship** is the same read as before, and 0.48.0's status line is carried here so one install answers it:
`author[path=... me=... store=... guildField=... mineRows=... otherRows=... unknown=... sample=[...]]`.

**Known limitation, stated rather than hidden.** Padding is written once per text view at its first attach and never
again (that rule is what stopped rows blanking). A view that is recycled from a row of one profile to a row of the
other keeps the first profile's padding until the view itself is recreated. Colour, gradient, picture, radius, border
and text colour all follow the row correctly, because they are applied per draw.

## 0.48.0: authorship and the role-colour route, reported in the status line

No drawing change. Two questions the two-profile and role-colour work depends on cannot be answered from a native log
line, because a native line goes to `android.util.Log` under the `ValencedAndroid` tag and never reaches the JS log he
copies. They are answered into the status line instead:

```
author[path=authorId|author.id|author.getId|boolean:<field>|none me=<user id|none> store=<class|none>
       guildField=<field|none> mineRows=<n> otherRows=<n> unknown=<n> sample=[author=<id> mine=<bool>]]
```

- `path` is the authorship route that actually resolved on his build, in the order the code tries them:
  `Message.authorId`, then `Message.author` with its `id` field, then `author.getId()`, then a boolean field whose name
  contains "currentUser".
- `me` is the current user id, resolved from `com.discord.stores.StoreStream.getUsers().getMeId()`, cached and retried
  until the store answers. `me=none` means the jar cannot classify a row at all.
- `store` is what `StoreStream.getGuilds()` returned, and `guildField` is whether `Message` carries a guild id. Those two
  are the whole native role-colour route: with both, a role colour is a member lookup and a role lookup; with either
  missing, it has to come from the JS half.

`mineRows` / `otherRows` / `unknown` are counted at every dress, so the split of a session is visible without a
per-row log.

## 0.47.0: the sweep dresses stale records, and finds a row's message by identity

**The test that threw every row away was one line:**

```kotlin
private fun dressSweptRow(row: ViewGroup) {
    sweptFound.incrementAndGet()
    if (dressed[row] != null) return          // <-- every row the sweep found
```

`found=457` is not 457 different rows. It is every `MessageView` the sweep walked past on every pass, counted again
each time. Most of them already had a record, so they returned on that line; `noBody=1` was the single row without a
record, and it had no body. That is why `noMessage=0` as well: nothing reached the message test, because nothing got
past the record test.

**A record is not proof that the row is dressed.** Two ways a row carries a record and is still bare: a recycled row
keeps the record of the message and body view it used to hold, and a record whose body view the row has replaced
points at a view that is no longer on screen. `refreshNowInner` repairs the second case, but only for rows in `rows`,
and a swept row was never in `rows`.

The sweep now checks the record instead of trusting it:

```kotlin
val entry = dressed[row]
if (entry != null) {
    val stale = current != null && (current !== entry.text || current.background !is BubbleDrawable)
    if (!stale) { sweptSkipDressed.incrementAndGet(); return false }
    sweptStale.incrementAndGet()
}
```

New tokens: `skipDressed=` (rows the sweep passed over because they really are dressed) and `stale=` (rows it
re-dressed because the record did not match the row).

**A row's message, found by identity.** The type probe found nothing on his build, so it is not a field of type
`Message` and not a no-arg method returning one. But a row we bind hands us the exact message object, so the first field
on the row, or on any superclass, whose value is that same object is the field, whatever its declared type says. That
runs once, on the first bind. `rowMessage=<Class.field (identity)|none>` says whether it worked, and from then on a
swept row is dressed with its real id and author, so the mine colour is right without waiting for a later bind.

**The two-second wait.** A row that the sweep cannot dress waits for the next event, and a row bound before the plugin
started never fires one. The sweep now chains: if a pass leaves an attached row still undressed it posts itself again
after 400 ms, up to 12 times, and stops as soon as a pass leaves nothing undressed. That is the one `postDelayed` in the
jar (it was zero before). It touches nothing but the sweep: no padding, no layout, no row mutation from the posted
callback, it returns immediately when the plugin is off or disposed, and it cannot chain past 12.

`sweepMiss` is now only set for a row with no body view at all - an empty body is a row still filling in - and it is
cleared every fourth pass instead of every sixteenth.

`dexdump -d`: one `setPadding`, zero `requestLayout`, one `postDelayed` (the bounded sweep chain above). Harness 12/12.

## 0.46.0: the picture is the whole fill, and the sweep actually finds rows

**A picture now owns the fill, and nothing else is painted.**

```kotlin
// draw(), fill pass: a picture means no colour under it at all
paint.color = if (image != null) 0 else color
paint.alpha = if (image != null) fillAlpha else 255

// draw(), after the fill: a picture means no pattern over it, and no gradient stops
if (image == null) {
    if (patternId in BubblePattern.countries) drawBands(...) else BubblePattern.draw(...)
}
```

The shader already replaced the colour - Android ignores a paint's colour RGB when a shader is set - so the colour was
never literally drawn under a loaded picture. The blue he saw came from the state where `imageUrl` is set and the
bitmap is not in hand yet: `image` was null, so the fill fell back to the colour, faded by `fillOpacity`. That is
`paint.color = color` with `withOpacity(bubbleColor, fillOpacity)`, which is #2B7FFF at partial alpha - blue, exactly as
he described. So the fallback is gone as well:

```kotlin
// before the fill is built
if (image == null && imageLoading) return   // nothing drawn while the picture is on its way
```

`imageLoading` is `imageUrl.isNotEmpty() && image == null`, and it is part of the drawable reuse check, so a push that
brings the bitmap rebuilds the fill. A row waiting for its picture stays as the client drew it instead of flashing the
colour. When the link is empty or the bitmap failed for good, the colour is painted exactly as before, which keeps the
rule that a broken link never leaves a bare row.

The transparency still reaches the picture: `paint.alpha = fillAlpha` on the same pass that draws the shader, with
`fillAlpha = fillAlphaOf(current.fillOpacity)` from the same `fillOpacity` the colours use.

New token: `img[have= loading= none=]`, counted per fill build. `none` climbing while he has a picture set would mean
the JS stopped sending `imageUrl` on later pushes; `loading` climbing means the bitmap never arrives.

**Why the sweep dressed nothing.** `sweep[ran=18 dressed=0 noBody=1 noMessage=0]` - the loop ran and looked at almost
no rows. It took the parents of the rows it knew:

```kotlin
for (root in rows.keys.toList()) {
    val parent = root.parent as? ViewGroup ?: continue
    parents.add(parent)
}
if (parents.isEmpty()) return
```

`rows` keeps rows after they leave the screen, and a detached view has `parent == null`. So on a phone where the rows
the jar knew had been recycled, `parents` was empty and the sweep returned before touching a child. The one row it did
examine had no body (`noBody=1`), and nothing reached `dress`, which is why `noMessage=0` too - the missing message
probe was never the reason.

The sweep now climbs instead of assuming: from every known row, up to six ancestors, each ancestor's children checked
for an exact `MessageView`, with one level of descent into a small wrapper (`childCount <= 16`) so a row's own container
between it and the list is not a blind spot. Every view is visited once per sweep (`IdentityHashMap`), the whole sweep
stops at 4000 views, and it is still throttled to one pass per 400 ms.

The message probe also looks further: a field of type `Message` on `MessageView` or any superclass, and if there is
none, a no-arg method returning `Message`. `rowMessage=<Class.field|Class.method()|none>` names what it found.

New tokens: `sweep[ran= dressed= noBody= noMessage= found= scanned=]`. `found` counts the MessageViews the sweep saw,
`scanned` the views it looked at, so a sweep that still dresses nothing says which of the two it failed at.

`dexdump -d`: one `setPadding`, zero `requestLayout`, zero `postDelayed`. Harness 12/12.

## 0.45.0: the sweep, and a picture that fades

**The ready-bare rows were never visited, not rejected.** A row is dressed from exactly three places: its own
`MessageView.setMessage` bind, the two body hooks (`setDraweeSpanStringBuilder`, `onTextChanged`), and
`onRowAttached` - which needs `rows[root]` to already exist. Every one of those is an event about a row the list has
just bound. A row that was already on screen when the plugin started was bound before the hook was installed, so no
event ever names it again until the list recycles it, and `refreshNowInner` only ever looks at `rows.keys`. That is the
12 `readyBare` rows: visible `MessageContentView` with text, and nothing in the jar knew the row existed.

His log says it directly: `binds=109`, `tracked=25` (only 25 rows were ever known), `dressed=47`, and at the moment of
the dump `dressedNow=0 bareNow=0` - every row the jar knew was detached, while 12 attached rows had a body with text and
no record.

Two numbers in that line that look wrong are not:

- `bare~=62` is arithmetic, `binds - dressed`, not a count of rows on screen. Fourteen rows were actually captured
  bare, and twelve of them were the ready ones.
- `retries=26/170/23` is scheduled / **frames fired** / dressed. `retriesFired` is incremented once per pre-draw frame,
  so 170 frames across 26 retries is about six frames each, and 23 of 26 ended with a dressed row. Nothing was
  scheduling in a loop.

**The sweep.** Once the jar knows any row, that row's parent is the list. `sweepRows` walks that parent's children,
takes each one whose class is exactly `MessageView`, skips rows that already have a record, and dresses the rest from
their own visible, non-empty body view. It is throttled to one pass every 400 ms, it is posted to the main thread, it
never sets padding and never requests layout, and a row it finds no body for is remembered in `sweepMiss` and skipped
until that map is cleared every 16th pass. It runs from a bind, from a row attach, and from every style push.

A swept row has no `setMessage` argument, so its message is read from a field the jar probes for at start: the first
declared field of `MessageView` whose type is `com.discord.chat.bridge.Message`. That gives the swept row its real id
and author, so the mine colour and the record are the same as for a bound row. If the probe finds nothing,
`rowMessage=none` prints and swept rows are still dressed, but with a blank id - which only affects which colour a row
of his own gets.

New status tokens: `sweep[ran= dressed= noBody= noMessage=] rowMessage=<field name|none>`.

**`ids[bound=,noted=…]` with `notedHits=109 of 109` is the JS doing its job.** His log has the JS line
"rows: every message row is noted for the jar" at 15:59:06: the JS reports every message id through `noteRows`, so
every bind is `noted`, which is what puts selection in relaxed mode. `boundSample` stays empty because that sample is
only taken for a non-noted row, and there are none. A missing id is not why a ready row stayed bare; the ids were
there all along, in the note set, which is exactly how we know those rows are real message rows.

**The picture now fades like a colour.** A `BitmapShader` ignores the paint colour's own alpha, so the picture fill
never took `fillOpacity`. `BubbleDrawable` takes a `fillAlpha` and the fill sets it only on the picture path:

```kotlin
val fillAlpha = fillAlphaOf(current.fillOpacity)          // render()
private fun fillAlphaOf(opacity: Float): Int = (0xFF * opacity.coerceIn(0f, 1f)).toInt()
paint.alpha = if (image != null) fillAlpha else 255        // draw(), the fill pass
```

One number from the style drives both: the colours carry it baked in (`withOpacity(..., current.fillOpacity)`), the
picture takes it as paint alpha, and the same `fillAlpha` is part of the reuse check so a change to the slider rebuilds
the drawable. `paint.alpha` goes back to 255 after the fill so the stroke and the pattern are untouched.

`dexdump -d`: one `setPadding`, zero `requestLayout`, zero `postDelayed`. Harness 12/12.

## 0.44.0: what a bare row actually is, and a longer wait for a filling-in one

Four things came back from the phone log. Three of them are not in the jar the way the log was read.

**(a) The reply test does not compare text, and never did.** `insideReply` is the only rejection:

```kotlin
idNameOf(view)?.let { own -> if (own.contains("reply", true)) return true }
if (view.javaClass.simpleName.contains("Reply", true)) return true
// then every ancestor up to the row, by id and by class name
```

There is no `text ==` anywhere on that path; `normalise` exists but is only used for the row log line. So a message
whose body happens to equal its quoted text cannot be rejected for that reason. The 43 rejections are the quoted body
inside `MessageViewReplyPreview` - his log's `bodyViews[seen=66 reply=37 hidden=2]` counts them - which is the
correct outcome: a bubble on the quoted text is the "bubble landed on the reply preview" bug from 0.3.0.

**(b) The first no-text bind is already not final.** Three things dress a row after the bind itself: the
`setDraweeSpanStringBuilder` hook, the `onTextChanged` hook on the body class, and the pre-draw retry. `retries=14/14/14`
is **scheduled / fired / dressed**, so all fourteen retries ended with a dressed row - that number was read as three
failures. It is the count of the mechanism working.

What this build does add is a longer wait for the one case that genuinely needs it. The retry used to give up after 120
frames whatever the row looked like. A row that already has its visible body view and is only waiting for the text to
land now keeps its retry for 600 frames (~10 s); a row with no body view at all still gets 120, because that row is a
media or embed row and will never have a body.

**(c) One token says why a row is bare.** `bareKinds` now ends with

```
why[noBody=<n> replyOnly=<n> hidden=<n> notReady=<n> readyBare=<n>] sample=[<the first body view, described>]
```

Those five numbers have not been measured yet - they arrive with the next phone log, and they are the point of this
build.

`noBody` = the row has no `MessageContentView` at all. `replyOnly` = the only one it has is the quoted text.
`hidden` = the body view is `GONE`/`INVISIBLE`. `notReady` = the body view is there with empty text. `readyBare` = a
visible body view with text that was still not dressed, which is the only one of the five that is a defect. `sample` is
the first such body view, described the same way as the row dump. These counters are cumulative and are written into the
`bare*` dump, not cleared.

**(d) Hopeless rows were already bounded, and are bounded tighter now.** The retry removes itself on dress, on detach,
on dispose, and on the frame budget, so a media row costs at most 120 walks and then nothing. `retries` cannot exceed
`retriesScheduled`.

**`bubbleStyle=no`** is `com.discord.chat.bridge.Message.declaredFields.any { it.name.equals("bubbleStyle", true) }`,
evaluated once at start. His build's `Message` string fields are avatarDecorationURL, avatarURL, buttonLabel,
clanBadgeUrl, clanTag, description, edited, editedTimestamp, gameApplicationId, iconUrl, id, lobbyAdditionalName,
lobbyTagIconUrl, nonce, obscureLearnMoreLabel, opTagText, stateAccessibilityLabel, stickerLabel, tagAccessibilityLabel,
tagIconUrl, tagText, tagType, timestamp, timestampTooltip, title, username. No `bubbleStyle` field exists there, so no
marker the JS half sets survives into the native message object, and the value prints `no` on every row regardless of
what the JS half does. It is not a signal about the rows; it only says that field is absent.

`dexdump -d`: one `setPadding`, zero `requestLayout`, zero `postDelayed`. Harness 12/12.

## 0.43.0: pattern scaled to the text, and one line naming the draw

**The scale was the defect.** `BubblePattern.draw` sized every shape from

```kotlin
val unit = minOf(rect.height(), 44f * density)
```

so on a multi-line bubble the unit was the pill's own height, capped only at 44 dp. Every shape is a fraction of that
unit - the whale's oval is `0.6 * unit` across, the cloudy oval `0.7 * unit` - so a tall bubble got shapes up to 44 dp
wide sitting behind text that is 14-16 sp. On a 3x phone that is a 132 px shape behind 45 px letters: bigger than the
words, exactly as he described.

The unit now follows the text: `minOf(rect.height(), textSize * 1.6f, 24dp)`. A shape is a little under two text lines
tall whatever the bubble's height, so a one-line and a five-line bubble show the same pattern at the same size.

The pattern's alpha also drops from 150 to 110, so it reads as a texture behind the words rather than a shape over them.

**The periodic seams are not from this draw path.** The whole bubble is one `drawRoundRect` with one shader, then one
clipped pattern pass whose shapes sit at seeded random positions - there is no loop over cells and no repeated x step
anywhere in `BubbleDrawable` or `BubblePattern`. The only fixed x steps in the file are `cactus` (columns at `width *
0.2`) and `sakura` (seven petals across the width), and both are strokes, not fills.

So the jar cannot explain a 61 px period. What can is the texture the JS half may be sending for a style: if `imageUrl`
is set, the fill is a `BitmapShader` of that image, and the seams would be the image's own tile edges showing through.
`draw0=[pattern= rect= image= angle= stops= text=]` now records, once, the first patterned draw: which pattern id, the
bubble's size, whether an image shader is in play, the gradient angle, the number of stops, and the text size. That one
line decides it.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`, two `drawRoundRect` (fill and
stroke). Harness 12/12.

## 0.42.0: one continuous gradient, edge to edge

His screenshot showed the gradient stopping about 20 px before the right edge with a flatter tail after it.

**There is no second fill.** `BubbleDrawable.draw` fills the box once:
`canvas.drawRoundRect(rect, radius, radius, paint)` with `paint.style = FILL`. The only other `drawRoundRect` in the class
is the optional stroke, which is transparent unless `strokeWidthDp > 0`, and the pattern overlay draws shapes clipped to
the same rounded rect, never a fill. So the seam was not two fills meeting.

**The width was never stale either.** The `LinearGradient` is built inside `draw()`, from the `rect` that `draw()`
computes in the same call out of the view's current layout. Nothing caches a width.

**The cause is the axis length.** It was built as

```kotlin
val dx = cos(angle) * rect.width() / 2
val dy = sin(angle) * rect.height() / 2
```

which is only long enough at 0 and 90 degrees. At any other angle the gradient ends inside the box and `TileMode.CLAMP`
extends the last colour from there to the edge. For a 140 x 40 bubble at 45 degrees the end lands at 119.5 px: 20.5 px
short, which is the seam and the flat tail he photographed.

Fixed with `BubbleGeometry.gradientHalfAxis(angle, width, height)` = `(|cos| * width + |sin| * height) / 2`, and the axis
direction `(cos, sin)`. That half-length is the farthest corner projected onto the axis, so the gradient reaches every
corner at every angle and nothing is clamped inside the bubble.

Two harness tests prove it: the axis covers all four corners at ten angles, and the old formula is shown to end 20.5 px
short at 45 degrees on a 140 x 40 bubble. Harness 12/12.

## 0.41.0: the row is dressed before its first frame

Scrolling up fast showed a message bare for up to a second. That is draw order: the row was dressed after it had already
been painted.

The pre-draw listener no longer removes itself on its first frame. It stays on the row until the row is dressed, and it
dresses before the frame paints, so the frame in which the body first appears is drawn with the bubble already on it.

- Removed on dress, on detach, on dispose, and when the row's recorded message is no longer the one it holds.
- `root.childCount == 0` returns immediately: a row with no children cannot have a body yet, so it is not walked.
- `PRE_DRAW_FRAMES = 120` is a frame budget, not a timer: after that many frames the listener gives up, so a media row
  that will never have a body does not cost a walk every frame for the rest of its life.

Nothing else changed: no new hook, same selection, same reply filter, same record, same drawing, same padding rule.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`, one `addOnPreDrawListener`, one
`removeOnPreDrawListener`. Geometry harness 10/10.

## 0.40.0: a reply can never be a body

1.2.51 recorded `MessageContentView#reply_text` as a body, so the reply preview's own text was being dressed. The reply
test missed it three ways, and all three are closed:

1. **The candidate's own id.** `reply_text` is on the view itself, not on an ancestor the walk reached. A candidate whose
   own resource id contains `reply` is rejected outright.
2. **Every ancestor up to the row, by id and by class name.** The walk no longer stops at the first ancestor it cannot
   name; it checks each one's id and class, and only the row itself ends it.
3. **The text-change path applies the same test** before it dresses anything. `replySkipped=` counts the text changes
   that were dropped for being inside a reply.

`currentBodyOf` and the zone dump use the same `insideReply`, so nothing can see a reply view as a candidate in one place
and not in another.

Unchanged: the class requirement, the sticky record, the retry, the drawing, the padding rule.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`.

## 0.39.0: the row is dressed when its text arrives

His report: some messages get their bubble only after a while, some never. That is a row bound before its text exists and
relying on one pre-draw retry.

The body class declares `onTextChanged` (it is in the method list the status line printed on his phone), and
`MessageContentView` is a subclass of it, so the jar now hooks `onTextChanged` on that class and dresses the row the
moment the text arrives:

- only for a `MessageContentView`, and only when the text is not empty;
- the row is the nearest ancestor recorded at `setMessage`;
- nothing happens if that row is already dressed for the message it holds;
- it sets the drawable and nothing else - no padding, no layout.

`textHits=` counts the dresses that came from this path. The `setDraweeSpanStringBuilder` hook stays but never fired on
this client.

Also in this build, from the explanation of 1.2.50:

- **A stale record is repaired where it is noticed.** `refreshNow` is the only place that sees a row whose recorded body
  has been replaced while the row is on screen, so it now dresses the current body there instead of only counting it.
  `refreshNow` is re-entrancy guarded, since dressing calls back into it.
- **The old drawable is no longer stripped before the new body exists.** When a row moves to a new message the record is
  dropped immediately, but the old view is restored only once the new body has been chosen. If selection finds nothing,
  the row keeps its drawable and waits for the retry instead of going bare.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`.

## 0.37.0: the body is MessageContentView, and the record belongs to one message

1.2.49 showed `pick0=MaterialTextView#alt_text_label` and `staleSample=[recorded[alt_text_label] current[MessageContentView]]`
with `bodyStale=637`. Selection had taken a picture's alt text as a body, the record kept it, and the row's real body
was never dressed.

1. **The body class is the only body.** `pick` returns a `MessageContentView` candidate or nothing. The id guesses, the
   body-text match and the largest-text-box fallback are gone, so a label, an alt text, an author name, a tag or a
   timestamp can never be dressed. A row with no `MessageContentView` stays bare, which is the text-only behaviour he
   asked for.
2. **The record belongs to one message.** When a bind brings a different message id to a row, the old view is restored and
   the record is dropped, so nothing from the previous message can stand in for the new one's body.
3. **A stale body is replaced in the same pass.** If the row's current `MessageContentView` is a different object from the
   recorded one (an accessories view that rebuilt its child), the current one is dressed immediately. `staleFixed=`
   counts it.

The body hook now also only accepts a `MessageContentView`, and may replace a stale record.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`. Geometry harness 10/10.

## 0.36.0: instrument for the rows that had a body and still ended bare

1.2.48 left two rows with a real `MessageContentView` (len=16, len=21) and no bubble, and `allLost=3` says a drawable went
on and came off. Three mechanisms can do that, and this build counts which:

- `bodyAlive=` the view this plugin dressed is still attached and still carries the `BubbleDrawable`.
- `bodyGone=` the same view is attached but its background is no longer ours: something replaced it.
- `bodyDetached=` the view we dressed is no longer attached: the row moved on without us.
- `bodyStale=` the row's current `MessageContentView` is a different object from the one we dressed, i.e. the accessories
  view rebuilt its child and our drawable stayed on the discarded one. `staleSample=[recorded[...] current[...]]` names
  both.
- `bareNoted=` how many bare rows carry a message id that the JS row hook reported, i.e. rows the `noteRows` re-walk
  should have caught.

`currentBodyOf` finds a row's present body without dressing it, using the same header and reply skips.

No behaviour change.

## 0.35.0: the dump only shows what can be a body

1.2.47's dump was filled by the header before it reached the body. `describeZone` walks the row with the header subtree and
the reply preview skipped, and applies the 24 cap only to what survives, so the dump is candidates rather than author
names. Each entry is `top:index Class#id(len,d)`. When the zone is empty it says `EMPTY zone=0 skipped=<n>`, which is the
answer that would mean the body really sits inside a skipped subtree.

`dressed0` uses the same dump, so a bare row and a dressed row can be compared view for view.

`withReply` no longer counts an uninflated `ViewStub#reply_preview_view` as a reply: a reply is counted only for a
reply-named class, or for a reply id on something that is not a ViewStub. On the previous reading every row scored
`withReply`, which made the number useless.

No selection change.

## 0.34.0: instrument for the rows that end bare

His report: messages containing `**` are the ones left without a bubble; replies are a small tail. This build dumps the
rows that end bare, so the view that draws a bold message names itself.

- `bare=[i=... n=... Class#id(len,d) ...]` up to eight rows that are on screen with no bubble. Each entry carries the
  row's index among its siblings and up to 24 of its views with class, resource id name, text length and drawee flag.
- `dressed0=[...]` the same dump for the first row that does get a bubble, so the two can be compared directly.
- `bareKinds[bareTotal= withBody= withReply= withNonBody= classes=...]` over the bare rows: how many contain a
  `MessageContentView` at all, how many contain a reply container, how many contain some other non-empty text view, and
  the class names of those others.

A row is only dumped once it has been bare on two separate refreshes, so a row that has just been bound and is about to
be dressed is not mistaken for a bare one. No selection, restore or retry change.

## 0.33.0: a row keeps its body view, and the reply filter narrows to the quoted container

1.2.45: `pickedClass=MaterialTextView` while `pick0=MessageContentView`, `restoreCauses[switch=11]`, `replyOnly=23`.

**The pick is sticky per row and message.** If the row already has a body view for the same message id, that view stays
its body: the bind re-dresses it and does not re-select. Before this, every bind re-ran selection, and when the body was
not ready at that instant the fallback picked the largest text box - a MaterialTextView, i.e. a label.

**A row with a body view never falls back to a label.** If a `MessageContentView` exists in the row but was not a
candidate (empty text, not ready), selection now returns nothing instead of a MaterialTextView. The row stays bare until
the retry finds the body, which is the correct outcome.

**The dress switch only restores when the message changes.** `previous.messageId != id` is now required, so a re-dress of
the same message on the same row cannot strip the old view.

**The reply filter is by container id.** It used to reject any view under an ancestor whose class name contained
"Reply"; it now rejects a view only when it is inside a container whose resource id contains "reply" (the row dump shows
`reply_preview_view`), or when the view itself is a reply-named class. `replyId=[...]` reports the id it matched.

**Counts that survive an empty screen.** `tracked=`, `allOurs=` and `allLost=` cover every row the plugin has ever
dressed, attached or not, so a status taken in settings still says whether the drawables are still ours. `lostSample`
now also reports `orig=some|none`, i.e. whether the view had a background of its own before this plugin touched it.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`.

## 0.32.0: the bubble stops coming off

1.2.44 settled the owner: `lost=0` and `stillOurs=10` on every row on screen, so the client never rewrote the body
background. `restores=20` is this plugin's own code taking the drawable off.

`restore()` had four callers. The mass one is the mine-colour wait in `render()`: when the style sets a colour for the
user's own messages that differs from the shared colour and `meId` is not known yet, it restored every dressed row and
returned. On a style push that is a screenful of bubbles removed at once, which is what he watched happen. It now draws
the shared colour and stays drawn; the next push, when `meId` is known, repaints with the right colour.

The other three are the dress switch (the row now shows a different body view, so the old one is put back), the disabled
style, and disposal. Those stay. `restoreCauses[switch= disabled=]` counts the first two so the next line can show which
one still runs.

**Original capture.** `originals[view]` was captured as `text.background`, which is our own `BubbleDrawable` if the view
was already dressed and the record had been lost. It now stores nothing when the current background is ours, so a
restore can never put a bubble back as if it were the original. The `bg=null` in `lostSample` is a body view that simply
has no background of its own.

**Reply preview.** The filter rejects a view only when it or an ancestor up to the row has "Reply" in its class name.
The quoted body lives there; the message's own body is a sibling, not inside it. `replyOnly=` counts rows where every
body candidate was reply-rejected, which is the case that would prove the filter is catching the real body. It is not
narrowed further, because the evidence does not yet say it is wrong.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`.

## 0.31.0: instrument for a bubble that comes off, and for a dress count that stopped

Two questions from his session: the bubble appears and then disappears, and `dressed` froze at 31 while binds went
145 to 231.

What the counters now separate:

- `stillOurs=` and `lost=` count the rows on screen whose body view still carries this plugin's `BubbleDrawable`, and the
  rows where something else replaced that background. `lostSample=[view bg=class]` names the first view that lost it and
  what is on it now. If `lost` climbs while `restores` stays flat, the client rewrote the background and setting one is
  not a winning strategy. If `restores` climbs with it, this plugin took its own drawable off.
- `restores=` counts every `restore()` call, i.e. every time this plugin put a view's original background back.
- `dressCalls=` every dress call, and `dressIds=` how many distinct message ids have ever been dressed. `dressed=`
  counts distinct row *view objects*, and the list recycles them, so it stops moving while work continues. `dressCalls`
  and `dressIds` are the numbers that show whether rows are still being dressed after the thirty-first.
- `cachedHits=` binds that returned because the row already had the same message and style; `nullPicks=` binds where
  selection found nothing.

No behaviour change.

## 0.30.0: the body is named, and its rejections are counted

His 1.2.42 line: `pick0=[MessageContentView(len=8,d)]`, `dressedNow=7 bareNow=0`. The body on this client is
`MessageContentView`, and the `d` flag says it is an instance of `com.facebook.drawee.span.SimpleDraweeSpanTextView` -
that is why the old drawee-class gate sometimes worked, and why the role emoji, also a drawee instance, could win.

0.29.0 did not find it by id or by class. The header skip removed the author name, the tags and the role emoji, the
empty-text rule removed the zero-length role icon, and what was left was the largest text box in the row, which is the
body. That was the fallback, not a name.

This build names it: `MessageContentView` by class simple name, any package, first in the pick order. Behind it, in
order: resource id `chat_list_adapter_item_text`, any id containing "message" with "text" or "content", the message
body text when the message carries one, then the largest text box in the row. `pickedClass=` in the status line records
the class of the view actually picked, every run.

For the rows that still end with no candidate: `noCand` lists the text views the walk visited, which proves the body was
seen, not that it passed the filters. `bodyViews[seen= hidden= empty= reply= time= parent= outside=]` now counts the
rejections of `MessageContentView` itself by reason, and `noCandCount=` counts walks that ended with nothing. No rule was
changed; the counters name the cause.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`.

## 0.29.0: selection by what the view says it is

1.2.41 named the bug: `pick0=SimpleDraweeSpanTextView#role_icon_view_unicode_emoji(len=0)`. The bubble was drawn on the
role emoji inside the header, not on the message. Selection was "first view of the drawee class", and the first such
view in a row is the role icon.

Selection changes, nothing else:

- The header subtree is skipped by its resource id (`header`). It holds the author name, the tags, the timestamp and
  the role emoji.
- The drawee class is no longer a gate. Any visible text view outside the header and outside the reply preview is a
  candidate.
- A view with no text is never the body. `role_icon_view_unicode_emoji` had length zero and that alone disqualifies it.
- The body is chosen by identity first: the resource id `chat_list_adapter_item_text`, then any id containing "message"
  with "text" or "content", then the message body text when the message carries one, then the largest text box in the
  row with the longest text as the tie-break.

Instrument: `row0` and the new `rowL` now dump up to 24 views of a row (child count, class, resource id, text length,
drawee flag), `rowL` captured at the first bind of a row that is already attached, so it is populated. `pick0` is the
view selection chose. `header=` counts header subtrees skipped.

`dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero `postDelayed`. Geometry harness 10/10.

## 0.28.0: instrument, fixed. row0 now always fires

Why `row0` was empty in 1.2.40: it was gated on `chosen == null`, and on this client selection never returns null - every
bind finds a candidate, which is also why `retries=0/0/0`: `scheduleRetry` lives in the same branch and was never
reached. So the dump waited for an event that does not happen, and the rows that look bare are rows that got a bubble on
the wrong view rather than no bubble at all.

This build captures unconditionally:

- `row0=[...]` the first row the plugin ever binds, at bind time: child count, and for each of the first ten views its
  class, resource id name, text length and drawee flag.
- `rowL=[...]` the same description for the first row on screen at the first style push, i.e. after the row is filled and
  laid out.
- `pick0=[...]` the view selection actually chose on the first dress, same format. This is the number that says whether
  the bubble is landing on the body or on a label.
- `dressedNow=` / `bareNow=` rows on screen with and without a bubble, counted on the main thread, refreshed on every
dress, push and `noteRows` batch. The old `bare~` was binds minus first-dresses and was never a count of rows.

No behaviour change, no new hook.

## 0.27.0: instrument only, no behaviour change

1.2.39 reported `bodyHits=0`, `rechecks=0` and `attach=row`. The body hook never fired, and the row attach listeners
never fired either, which means rows are bound while already attached on this client.

This build changes no behaviour. It reports, in the status line, what is needed to name the body view without an APK:

- `bodyHook=` `ok:<Class>.<method>(<params>)`, `noClass`, or `noMethod`. The hook is resolved once, at start, not
  lazily; 0.26.0 recorded nothing when it failed, which is why its failure was silent.
- `draweeMethods=[...]` every method the body class declares, sorted. If `setDraweeSpanStringBuilder` is not in that
  list, the list says what is.
- `row0=[...]` for the first row that failed selection: its child count and, for each of the first ten views, the class
  name, the resource id name (for example `chat_list_adapter_item_text`) and, for text views, the text length and whether
  it is the drawee class.
- `retries=<scheduled>/<fired>/<dressed>` for the pre-draw retry.

## 0.26.0: the bubble is applied to the body view itself

The 1.2.38 status line showed the search never finds the body: 150 TextViews rejected as "not drawee" across 69 binds, and
`noCand` never recorded, meaning the relaxed walks found no TextView at all in the rows that stayed bare. The row is
empty at `setMessage` and the single pre-draw retry fires before the body is set.

The body is not searched for any more. Discord sets message content through
`com.facebook.drawee.span.SimpleDraweeSpanTextView.setDraweeSpanStringBuilder(SpannableStringBuilder)`; the two
community plugins for this client (`message-logger`, `mention-avatars`) hook the same class and method. The jar now hooks
it and, when it fires, climbs from the view to the nearest ancestor that is a row recorded at `setMessage`, then dresses
that row with that view as the body.

Because that hook fires inside `setMessage`, the `setMessage` hook is now a before/after pair: `recordRow` (before)
records the row, its id and its message, and `bind` (after) does the old selection work. A row is therefore known by the
time its body arrives.

The first drawee view a row sets after a bind is taken as the body; a later one in the same bind (an embed, a link card)
cannot take the bubble away from it. Reply previews are still skipped.

The chat list's child-attach listener is gone. Reflection over the list's own methods could not find a one-argument
`addOnChildAttachStateChangeListener` on this client (`attach=noMethod`), so the plugin watches each row's own
`View.addOnAttachStateChangeListener` instead: the same event, plain Android, no proxy. `attach=row` in the status line.

New status field: `bodyHits=` counts rows the body hook dressed.

`dexdump -d`: one `setDraweeSpanStringBuilder` reference, zero `Proxy`, one `TextView.setPadding` call site, zero
`requestLayout`, zero `postDelayed`.

## 0.25.0: a reported row is dressed even with an empty body view

His 1.2.37 line: `binds=53 dressed=20 notedHits=50 attach=noIface rejects[drawee=426 hidden=9 reply=11 empty=65]`.
The id path works; the dressing was still dropping rows.

1. **Empty text never blocks a reported row.** A reported row now always takes a candidate: the matching or non-empty
view first, then the biggest drawee view, then, for a reported row, the first drawee view whatever its text. The view
is the box; the text arrives when it arrives and the drawable does not read it.

2. **`drawee`, `hidden` and `reply` stay real rejects**, as asked.

3. **The attach listener was failing on the interface name.** It looked the interface up as
`androidx.recyclerview.widget.RecyclerView$OnChildAttachStateChangeListener` by name, which failed even though the
RecyclerView class itself loaded (`noIface`). It now takes the interface from the parameter type of the list's own
`addOnChildAttachStateChangeListener`, which is exactly the type the chat list was compiled against and is already
loaded. `attach=` reports `ok:<list class>` or `noMethod` / `noProxy` / `addFailed:<exception>`.

4. **The status line splits the two paths**: `dressedNoted=` and `dressedOld=` say which path dressed the rows. One
more field, `noCand=[classes]`, records the classes of the text views in a reported row that produced no candidate at
all, which is the only remaining way a reported row can go bare.

Unchanged: id check first, no content matching, no window test for reported rows, single `setPadding` at first attach,
no `requestLayout`, no `postDelayed`, the pre-draw retry, the 500-id cap. `dexdump -d`: one `setPadding` call site, zero
`requestLayout`, zero `postDelayed`.

## 0.24.0: the reported id decides, before anything else

His 1.2.36 status line: `binds=149 dressed=26 noted=75 notes=550 revived=note0 bodyField=none body=149`
`rejects[drawee=1656 reply=76 outside=209 empty=29]` `recycler=yes attachListener=no`.

1. **The id check now runs first.** In 0.23.0 the `body=` counter was my label for "the message carried no text";
it counted, it did not exit. What actually blocked those rows was selection: with no body text, the strict window test
rejected the drawee views of rows whose geometry was not settled yet. Both are fixed. The reported id is read straight
after the message id, before any body work, and a reported row is dressed with no text, no content matching and no body
exit. The `noText` counter no longer counts reported rows.

2. **A reported row skips the window test.** `insideRow` was the second-largest reject (209). A row the JS row hook
reported is a message row by construction, so its drawee views are the body even when the row's window geometry is still
zero. The unrelaxed path also stops rejecting a view that has no size yet: an unmeasured view at 0,0 is not evidence of
being another row.

3. **The attach listener now says why it failed, and retries.** `recycler=yes` in 0.23.0 only meant the RecyclerView
class loaded; nothing reported whether a parent was found, and `installAttachListener` ran at bind time when a row's
parent chain often stops before the list, then returned silently. The status line now carries `attach=` with one of
`noClass`, `noParent`, `noRecycler`, `noIface`, `noProxy`, `addFailed:<exception>`, `ok:<list class>`, and a row that has
no list ancestor yet asks to be retried once it attaches.

4. **New status fields.** `notedHits=` counts binds whose id was in the reported set, which is the decisive number: if it
stays 0 while `notes=` climbs, the two id spaces differ. `ids[bound=…,noted=…]` shows one id from each side so they can
be compared, and `outsideSample[row(…,w x h) view(…,w x h) class]` shows the first rejected pair's rectangles.

Everything else is unchanged: single `setPadding` at first attach, no `requestLayout`, no `postDelayed`, the pre-draw
retry, the 500-id cap, and the status line. `dexdump -d`: one `setPadding` call site, zero `requestLayout`, zero
`postDelayed`.

## 0.23.0: the JS row hook says which rows are messages

`RowManager.prototype.generate` builds every chat row in every channel before any text view exists, so the JS side
knows which ids are message rows. That fact is now the authority for the bubble.

New native call, exactly this name:

```ts
callNativeMethodSync('com.z3em99.message-bubbles.noteRows', [JSON.stringify(['1234567890', '1234567891'])])
```

`org.json.JSONArray` of ids; batches are fine and can repeat ids. Each call keeps the last 500 ids, dropping the oldest
first, so the set cannot grow without bound.

At `setMessage`, if the id read from the message is in that set, the row is dressed with no content matching at all: no
text comparison, no body text required. The view walk still picks the body (drawee class, visible, inside the row, not
the reply preview, not a timestamp), and a row with several empty drawee views falls back to the biggest box. A row
whose id is not in the set keeps the previous behaviour, so nothing that works today stops working.

`noteRows` also walks the rows already bound: any bare row whose id is in the batch is dressed immediately, which covers
a row that was on screen before the JS side reported it.

**Diagnostic.** The status line now reports `bubbleStyle=yes|no`, read from the native `Message` class, so we learn
whether a marker set in JS survives into native. It also reports `noted=` (ids held), `notes=` (ids received) and
`revived=note<n>`.

`dexdump -d` on this jar: one `TextView.setPadding` call site, zero `requestLayout`, zero `postDelayed`, one
`addOnPreDrawListener`, `addOnChildAttachStateChangeListener` present, `JSONArray` present.

## 0.22.0: the body comes from the message, and there is a status line the JS half can print

His log is the plugin's JS console, which never carries native lines, so every native log line in every build up to
0.21.0 was invisible to him. This build adds a native method that returns the counters as one line of text:

```
com.z3em99.message-bubbles.status  ->  "bubble status: binds=… dressed=… bare~=… pushes=… revived=push…,attach… rechecks=… rejects[drawee=… hidden=… parent=… empty=… time=… reply=… outside=…] bindExits[object=… arg=… id=… body=…] bodyField=… bodySample='…' strings=… recycler=… attachListener=…"
```

The JS half should print that string once after the first push and when the log is copied. It reads only counters, so it
is safe to call from the JS thread. `bare~` is approximate (rows are held weakly, the maps are main-thread only).

**The body text now comes from the message object, not from the view.** At `setMessage` the row records the message's
own text, looked up through the first String field named content, text, body, message, plainContent, formattedContent,
rawContent or contentText. Selection then uses that text as the authority: a drawee view whose text matches wins, and a
row with a single drawee view is dressed even while that view is still empty, because the message says it has text and
the drawable only needs the view's box. A row with several drawee views and none matching falls back to the old rule.

If the message object turns out not to carry the text, `bodyField=none` and `strings=` in the status line list every
String field the class does have, which answers the question without another build. Behaviour in that case is the old
behaviour plus the single-candidate acceptance, so there is no regression.

**A child-attach listener on the chat list.** From a bound row the plugin climbs to the nearest RecyclerView ancestor
and adds one `OnChildAttachStateChangeListener` through a dynamic proxy, so no androidx type is needed at compile time.
Every row that comes on screen gets one look: if it was bound but never dressed, it is dressed now. Event-driven, no
timer, no loop. `recycler=` and `attachListener=` in the status line say whether it was found and installed.

The push still repaints dressed rows on a style change, and now logs unconditionally before doing anything:
`push enter rows=… seen=… dressed=… attached=…` and `push repainted=… revived=… bare=…`.

`dexdump -d` on this jar: one `TextView.setPadding` call site, zero `requestLayout`, zero `postDelayed`, one
`addOnPreDrawListener`, `addOnChildAttachStateChangeListener` present, `Proxy` present. Geometry harness: 10/10 pass.

## 0.21.0: a style push reaches a bare row

0.20.0's pre-draw retry did not help on the phone, and the reason is in 0.20.0's own note: a skipped row has no entry in
`dressed`, and the push only walked `dressed`. A row that never binds again was therefore unreachable forever, and a
retry that fires once, before the text is ready, dies without a second chance.

The push no longer walks the cache. It walks `rows`, a weak map of every row that has bound since the plugin started,
skipped ones included, each with the message it was bound to. For a row already in `dressed` it repaints as before. For
a row with no entry that is still attached to a window, it re-runs body selection once and dresses the row if a body is
there now. That is the same drawable-only operation as a normal dress: it never sets padding and never requests layout.

The retry from 0.20.0 stays, with one addition: when a row is bound before it reaches a window, `viewTreeObserver` is not
alive and no listener could be added, so it now waits for the row's attach and schedules the one pre-draw attempt then.

`dexdump -d` on this jar: one `TextView.setPadding` call site, zero `requestLayout`, zero `postDelayed`, one
`addOnPreDrawListener`, one `removeOnPreDrawListener`, `addOnAttachStateChangeListener` present, `isAttachedToWindow`
present. No timer of any kind.

Log line on a push: `push repainted=<n> revived=<n> seen=<n>`, where `seen` is every row the plugin has seen bind,
`repainted` the ones already bubbled, and `revived` the bare ones this push dressed. If `revived` stays 0 while rows are
still bare on screen, the skip is not a timing problem and selection itself is rejecting those rows.

**Rows bound before the hook was installed** are not in `rows` until they rebind, so a push cannot revive those. That
case needs a walk from the window root down to the chat list, which this build does not do.

## 0.20.0: one-shot retry for a row whose text was not ready

0.19.0 skipped a row when its body text was empty or not final at bind time and never looked at it again, so some rows
stayed bare until something else touched them. 0.20.0 adds exactly one second chance per skip and nothing more.

On a skip, `scheduleRetry` attaches a single `ViewTreeObserver.OnPreDrawListener` to the row (`ViewGroup`). On the row's
next pre-draw it removes itself first, re-runs the same `select` walk once, and calls `dress` if a body is found now.
Then it is gone: no re-arm, no loop, no timer. There is no `postDelayed` and no layout-change listener in the jar.

The listener is also removed if the row detaches from the window before it fires, so a recycled view never carries a
listener for a message it no longer shows. `dispose` walks the retry map and removes every live listener, and unhooking
the plugin clears the map.

The retry path never sets padding and never calls `requestLayout`; it only sets the background drawable, the same way a
normal dress does. `dexdump -d` on this jar: one `TextView.setPadding` call site (the 0.19.0 first-attach write), zero
`requestLayout`, one `addOnPreDrawListener`, one `removeOnPreDrawListener`, zero `postDelayed`.

**A skipped row is not in the per-view record.** `dressed` only gets an entry when `dress` runs, so a row that was
skipped has no entry at all. A style push therefore cannot reach it (the push only repaints rows already in `dressed`).
What does reach it is a later bind of the same row, which runs `select` again, and now the pre-draw retry.

## 0.19.0: padding written once per text view

`dexdump -d` shows exactly one `TextView.setPadding` call site and **zero** `requestLayout`. The padding is written the
first time this plugin attaches to a given text view, and never again - not on a bind, not on a style push, not when a
row is rebound after scrolling. That single write lands with the view's first layout, so it is part of the initial
measure rather than a re-layout of something already on screen, which is what blanked rows.

The box is still clamped to the view, so nothing draws outside its bounds, and it uses the padding actually applied to
that view, so the pill stays consistent with the text even when a newer style asks for something else.

**What happens when the Padding slider moves with a chat open**: rows already on screen keep the padding they were
given at their first attach, and so keep their pill size, until their text view is recycled (scrolled away and back).
New rows and recycled rows this plugin has not seen before get the new padding at their first attach. Nothing
re-layouts an on-screen row, so nothing blanks.

## 0.18.0: no layout at all

`dexdump -d` on this jar finds **zero** `setPadding` and **zero** `requestLayout` references. The plugin never changes
a text view's padding and never asks for a layout, so a row cannot be blanked by a re-measure inside the native list.

- The pill's breathing room lives inside the drawable's own box: the box is the text's line extents grown by the
  horizontal and vertical padding, clamped to the view. The text stays exactly where Discord put it.
- On a bind, a text view whose text is empty (or not final yet) is skipped; the row is dressed on its next bind. The
  one-shot pre-draw listener is gone with it.
- `initial` is parsed: `initial: true` stores the style and lets each row pick it up at its next bind; a later push
  redraws the rows already on screen by setting only the drawable.
- Text colour is written only when `textCustomColor` is true; a colour captured from the view is never written back.
- `imageUrl` draws the picture with a `BitmapShader` clipped to the pill, cached by URL, loaded off the main thread,
  with the colour or gradient underneath until it arrives.

Trade-off: because nothing may re-layout, a side where Discord's text view has no padding of its own gets a pill
that hugs the glyphs on that side (the box is clamped to the view). That is the price of never requesting a layout.

## 0.17.0: the vanishing text, spans, and a picture fill

**What the alpha path actually was.** `dexdump -d` on this jar shows ten `setAlpha` references and every one of them
is `Paint.setAlpha` (the pattern and stroke paints) or the `BubbleDrawable.setAlpha` override the framework calls.
There is no `TextView.setAlpha` and no `View.setAlpha` anywhere, and `fill` / `border` only ever become the alpha of
the fill and stroke colours, never a view's alpha. So the fill value was not reaching the text.

**What could still make text vanish**: `render` wrote back a text colour captured from the view. A row captured
mid-fade can hold a transparent colour, and writing that back leaves the text invisible until something else
repaints it - "not every time". Now only a colour this plugin painted is ever written, a captured colour is never
restored, and a captured colour with zero alpha is refused outright.

**Spans.** `dexdump` finds zero `setText` calls in the jar: the text is only read (length, the timestamp regex), never
rewritten, so custom emoji spans cannot be dropped by this plugin.

**`imageUrl`.** Downloaded on a two-thread pool with an 8 MB LRU cache keyed by URL, one retry then remembered as
failed, and drawn with a `BitmapShader` covering the pill inside the same rounded clip. The colour or gradient stays
underneath while it loads or if it fails, and a pattern still draws over the picture. The row is redrawn on the main
thread when the bitmap arrives.

## 0.16.0: the ten seasonal ids

Each maps onto the family it names, with the same density and weight as that family:

| id | shape |
|---|---|
| ramadan | starry (four-point stars, scattered) |
| eid | party (confetti dashes at an angle) |
| winter | snowflake (rotated squares) |
| christmas | snowflake, lighter (alpha 105 instead of 150) |
| newyear | party |
| halloween | starry |
| spring | autumn (petal ovals at an angle) |
| summersun | starry |
| autumnleaves | autumn |
| firstsnow | snowflake |

Countries still draw no emblem and leave `patternColor` unused. The clipping fix and its diagnostic line are unchanged.

## 0.15.0: custom text colour back, corner-aware padding, countries and five new shapes

- **Custom text colour is painted again**, but only when `textCustomColor` is true and `textColor` is present; otherwise
  nothing is painted and his Role Text Color plugin owns the colour. `textRoleColor` stays parsed and ignored, and the
  start log says which of the two is in effect.
- **The clipping fix**: at a 16 dp radius the stadium curve reaches into the first and last characters unless the
  horizontal inset clears it. The inset is now `max(padding, cornerInset(radius, textTop, lineHeight) + 1 dp)`, capped
  at a third of the text width so it can never squeeze the text. `BubbleGeometry.cornerInset` is pure maths and the
  harness tests it (a 16 dp radius at 3x demands more than 8 dp; an 8 dp radius demands nothing).
  Padding changes also call `requestLayout()` now.
- **Diagnostic**: the first three bubbled rows log `box w= h= lines= widest= lineLeft= pad=L/R layoutW= scrollX= dir=`.
  If `layoutW` is larger than `w`, Discord itself is laying the text out wider than the view and clipping it; if the
  numbers agree, the curve was the cause and this build fixes it.
- **Country styles** (16 ids): fill is the first gradient stop, the remaining stops are equal bands in the bottom 7 dp,
  clipped to the rounded shape. The reference image shows no emblem on the band, so no emblem is drawn and
  `patternColor` is unused for these; the band is what the picture shows.
- **Five new shapes**: hedgehog (dense small scatter), whale (wide soft ellipses), sunflower (five-petal flowers),
  kite (tilted four-point stars), cactus (short vertical segments).
- Harness: 10 of 10 pass.

## 0.13.0 / 0.14.0: text colour handed back, and the drawn bubble styles

- **No text colour is painted on a bubbled row.** `textCustomColor` / `textRoleColor` are parsed and ignored, the
  start log says `text colour left to the client`, and `restore` no longer touches the colour, so nothing fights his
  Role Text Color plugin. The contrast helpers stay in the code but are not applied - that was the one instruction
  that conflicts with "never paint text colour", and not painting wins.
- **One colour for all bubbles**: when `mineColor` equals `color`, the mine test returns immediately - no author-id
  read, no reflection, no native lookup, no repaint - and the "wait for meId" gate only applies when the two colours
  actually differ, so there are no bare rows at startup.
- **Drawn styles** (`pattern`, `patternColor`): 16 ids - panda, fox, bunny, kitty, penguin, bee, snow-day, blossom,
  autumn, summer, cloudy, moonlight, starry, party, sakura, citrus - drawn with Canvas primitives over the fill,
  clipped to the rounded pill and under the text. Every shape is deterministic (seeded generator) so a pill looks the
  same while scrolling, and alpha stays at 150/255 (snow-day 100/255) so nothing covers the middle at full opacity.
  Empty means a plain fill; an unknown id draws a plain pill and logs once.
- Patterns follow `fill` transparency and are drawn under the stroke.

## 0.12.0: mine colour actually applies, and gradient fills

**Why every bubble took the other-people colour.** Two faults, both in the mine test:
- the author id was read only from a field named `authorId` / `author_id`, or an `id` field on the `author` object.
  A build that exposes it through a getter resolved to null, so "mine" was never true. It now also tries
  `author.getId()`, and both sides are compared as strings, so a numeric field never compares unequal to a string id.
- the signed-in id was resolved once at plugin start, when Discord's user store is not ready, and never retried.
  It is now resolved lazily on the first bind and retried until it answers, then cached. `meId` from the payload is
  still used first when present.

Repaint: every style change re-renders the rows already on screen from the current style, without dropping the row
cache, so the no-id to id transition repaints them. A drawable that has not changed is reused, so it does not flicker.

The first three rows now log `mine row author=… meId=… native=… mine=… color=mineColor|color`, which settles any
remaining mine question from a phone log. `color` and `mineColor` are separate fields; the mine branch reads
`mineColor` and only falls back to `color` when `mineColor` is null.

**Gradients.** `mineGradient` and `othersGradient` are arrays of colour strings, first stop to last. Two or more
stops paint a LinearGradient across the pill, clipped to the same rounded shape; any number of stops works. Empty or
missing means solid `mineColor` / `color` exactly as before. The `fill` transparency applies to every stop, and the
text colour is chosen by the worst contrast across all stops, so a light-to-light gradient gets dark text and a
dark-to-light one still reads at both ends. `fillAngle` (degrees, 0 = left to right) is optional.

## 0.10.0: the pill hugs the text, real transparency keys, text colour owned here

The stretched pill with clipped text came from 0.9.0 drawing the bubble on the ROW, from the avatar's left edge to
the text's right edge, clamped to the row width. That is gone.

- **Bubble is measured from the text again.** It is drawn on the body TextView from the layout's own line extents,
  each clamped to the text view's content box, so a short line gets a short pill, a long line wraps inside it, and
  nothing can extend past the text and look clipped.
- **Padding is 8 dp horizontal, 5 dp vertical** (`padding`, with an optional `paddingY`); the bubble adds exactly that
  around the text on all four sides.
- **`fill` and `border`** are read as whole percentages (0 solid, 100 invisible) and applied to the fill and stroke
  alpha, so the transparency sliders do something. `fillOpacity` / `strokeOpacity` are still read as a fallback.
- **Text colour on a bubbled row belongs to the jar.** `textCustomColor` wins; otherwise the text gets a readable
  contrast colour for the fill (white on a dark fill, near-black on a light one). `textRoleColor` is parsed but the
  role colour itself is not available on this build, so it lands on the same readable colour. With the bubble off,
  nothing is painted and the client keeps its own colour.
- **meId**: while a mine colour is set and meId has not arrived, no bubble is drawn at all, so his own messages are
  never coloured as everyone else's for those first seconds; the style change that brings meId repaints every row.
- **avatarInside is gone.** It was what stretched the pill across the avatar and it broke reply/OP rows. The key is
  still accepted and ignored; the reference preview shows the avatar outside the pill.
- **Geometry harness**: `harness/` compiles the shipped `BubbleGeometry.kt` and tests short line, long line, multi
  line, reply row, OP row, right-aligned text, an empty line and no lines. `cd harness && ./gradlew test` - 8/8 pass.

## 0.9.0: avatarInside diagnostics, and a cheaper dress path

- **avatarInside probably found no avatar.** The row's avatar was looked up only as an `ImageView` of at least 24dp, at
  bind time; a freshly bound row is not measured yet (0x0) and Discord does not always use an `ImageView`. Now the
  lookup accepts an `ImageView` or any view whose class name contains "Avatar", retries exactly once after the row's
  next layout, and only when the row was unmeasured, so it cannot loop. A miss logs
  `avatar: not found in row (<n> views, min <px>px): <class WxH, …>` with up to 12 child classes, which names what
  the row actually contains. The drawing itself is unchanged: one bubble on the row behind avatar and text, no
  reparenting, row background restored on clear/stop.
- **Dress path made cheaper.** `setPadding` is only called when a value actually changed (it forces a layout pass);
  background assignments are guarded by identity; `RowBubbleDrawable` caches its rectangle and recomputes only when the
  text layout, padding, avatar size or row size changed, instead of calling `getLocationInWindow` on every frame.
- **meId hardening.** An empty string or `"0"` counts as absent, and an author id of null or 0 is never compared, so
  a message without an author cannot match an empty id.

## 0.8.0: body-only gate, meId from JS, role colour dropped

- **The gate is now one rule.** A bubble is drawn only on a `SimpleDraweeSpanTextView` that is visible, in the row,
  with non-empty text that is not a timestamp, and not inside the reply preview. There is no exact-match route and no
  length ranking any more, so a name or a label can never win, and a row with no such view stays bare.
- **`meId`** (string) in the payload decides "mine": the message's `authorId` (or `author.id`) compared as a string.
  The old native paths stay as fallbacks; they resolve to nothing on his build, so without `meId` every bubble uses
  `color`. `mineMode` reports which path is live.
- **Role colour is not available and is no longer attempted.** `Message.textColor` is white for every message on his
  build, and no verified store path to a guild/member role colour exists: the public Valenced source and every plugin
  in the community repo were searched and none reads one. `roleColor` and `textRoleColor` are accepted and ignored;
  the start log says `role colour: not available (...)`.
- **`avatarInside`** (0.7.0) is unchanged: one bubble drawn around the avatar and the text, no reparenting, opt-in,
  row background restored on clear/stop, wrapped so a failure falls back to the text bubble.

## 0.6.0: role colours, text colours, and mineMode

Style JSON now:

```json
{"enabled":true,"color":"#RRGGBB","mineColor":"#RRGGBB","roleColor":false,
 "radius":16,"strokeColor":"#00000000","strokeWidth":0,"padding":8,
 "textRoleColor":false,"textCustomColor":false,"textColor":"#RRGGBB"}
```

- `roleColor: true` makes the bubble take the message's own role colour, read from the `textColor` field on
  `com.discord.chat.bridge.Message` (the field message-logger reads for guild tags). `0` or a missing field falls back
  to the custom colours, mine first.
- `textRoleColor: true` sets the body text to that same role colour; `textCustomColor: true` sets it to `textColor`
  and wins when both are true; both false leaves Discord's colour exactly as drawn. The original text colour is
  remembered per row and restored on clear and on stop, the same way the background is.
- Missing keys keep the previous behaviour, so an old payload still works.
- `com.z3em99.message-bubbles.mineMode` is a read-only native method returning the `mine: <mode>` string, because the
  native start log does not reach the plugin log the JS half shows.
- Unchanged: the confidence gate, the per-row cache, the single walk with the early stop, the timestamp/reply/length
  rules, `BubbleDrawable`, 8dp default padding, `setStyle` / `clear`.
- Limits: `setTextColor` sets the base colour only, so text with its own colour spans (mentions, code blocks, coloured
  inline text) keeps those colours. Role colour is whatever Discord computed for that message; whether it is non-zero
  for a given author can only be seen on the phone.

## 0.5.0: no flash, and a separate colour for his own messages

0.4.0 ran smooth and looked right, but for the first ~10 seconds bubbles sat on the author name and then corrected
themselves, because the weak first pass dressed the row before the body's text existed.

- **Only a confident match is dressed.** The winner must be the drawee span text view, or its text must be exactly one
  of the `Message` object's own strings. Anything else draws nothing and waits for the row's one-shot pre-draw
  listener; a row that never becomes confident stays bare.
- **Two colours.** The style JSON gains `mineColor`:
  `{"enabled":true,"color":"#5865F2","mineColor":"#RRGGBB","radius":16,"strokeColor":"#00000000","strokeWidth":0,"padding":8}`
  Absent or null means "same as `color`".
- **How "mine" is decided**, resolved once at start and logged:
  1. a boolean field on `Message` whose name contains "currentUser", if the build has one;
  2. otherwise the message's `authorId` (or `author.id`) compared with the signed-in user's id, read from
     `com.discord.stores.StoreStream.getUsers()` via `getMeId()` or `getMe().getId()`.
  The start log line prints which of these was found, e.g. `mine: author id vs current user 1234…` or
  `mine: author id found, current user id NOT reachable`. In the second case the split cannot work and every bubble
  uses `color`; that log line is the evidence either way.
- Unchanged from 0.4.0: the per-row cache, the single walk with the early stop, no post per row, no allocation in the
  selection path, drawable reuse, the timestamp/reply/length rules, `BubbleDrawable`, 8dp default padding, and the
  native method names.

## 0.4.0: same selection, cheap path

0.3.0 picked the right view but made the chat hang and feel slow. The selection logic is unchanged; the work around it
is gone.

- **No per-row post, no second pass.** Selection runs once, inside `setMessage`. The only `post`s left are on a style
  change and on stop.
- **One walk per row.** The subtree is walked once, depth first, and the walk stops as soon as a drawee span text view
  whose text equals one of the `Message`'s own strings is found. If no such view exists the walk finishes and ranks.
- **Per-row cache.** `WeakHashMap<row, Dressed(messageId, styleVersion, text)>`: same message id and same style means
  the row is already done and the hook returns immediately. Cleared when the style changes or the plugin stops.
- **No allocation in the selection path.** Length is read from the `CharSequence` first, so short labels are dropped
  without building a String; timestamps are matched on the `CharSequence`; equality and substring checks use
  `TextUtils.equals` / `CharSequence.contains`; the location `IntArray` is reused; the candidate list is only built
  for the 3 logged rows.
- **Drawable reuse.** Each `BubbleDrawable` carries the `styleVersion` that made it, so `render` returns without
  touching the view when nothing changed.
- **Late text.** When a row has no candidate yet, one `ViewTreeObserver.OnPreDrawListener` is attached to that row
  (one-shot, removed on the first draw) instead of a global post per row.
- Unchanged: the whole selection and scoring from 0.3.0, the drawee/visibility/bounds/reply/timestamp rules, the
  strict-longer-than-runner-up rule, `BubbleDrawable`, 8dp default padding, the native method contract.
- Known trade-off: because of the row cache, if Discord resets a row's background without binding it again (a theme
  switch, say), the row keeps no bubble until the style changes or it is rebound.

## 0.3.0: bubble landed on the reply preview and the timestamp

His verdict on 0.2.0: the bubble was on the Reply line and on the timestamp, not on the message body; the duplicate
was gone. Shape now decides before score does.

- **Rejected by shape:** text shorter than 3 characters, any text matching a time/date pattern (`3:09 AM`,
  `12/28/26`, `Today at 9:12 PM`, `28 Dec`), and anything inside the reply preview (the view or an ancestor up to
  the row whose class name contains "Reply").
- **Length is a real weight:** `2 × characters` (capped at 200), so the body, which is the longest text in a row,
  beats labels. The winner must be strictly longer than the runner-up unless it is the drawee span text view.
- **New body signal:** every String field on the `Message` object is collected, and a candidate whose text equals one
  of them scores +60 ("in-message"). This does not depend on the field being named `content`, which the phone log
  suggests it may not be.
- **Second pass:** after the row is laid out the selection runs once more (one `post` per row), in case the body text
  lands after `setMessage` returns. The previous bubble is removed if the choice changes.
- **Log** for the first 3 rows: winner and runner-up with class, score, length and text, plus a compact
  `class:length:score` list of every candidate.
- Unchanged: drawee +100, visibility/parent/bounds checks, opaque +30, not-centred +20, measured +15, hugs +5,
  the `BubbleDrawable`, the 8dp default padding, and the native method contract.

## 0.2.0: what changed after the first phone test

The 0.1.0 jar hooked `MessageView.setMessage` and drew, but the bubble landed on a second TextView holding a dim,
centred copy of the message text, so every message appeared twice with a small purple pill.

- **No "longest text" fallback any more.** A candidate only counts if it is a
  `com.facebook.drawee.span.SimpleDraweeSpanTextView` (the class message-logger styles as the message body) or its
  text matches the message content exactly / by a 24-character substring. If nothing qualifies, no bubble is drawn.
- **Rejections and scoring.** Not `VISIBLE`, no parent, or outside the row's bounds are dropped. Zero-size views are
  only dropped when the row has a measured candidate, because a freshly created row has not been measured when
  `setMessage` runs. Remaining candidates score: drawee +100, exact +50, substring +10, opaque text colour +30
  (the duplicate is dim), not centre-horizontal gravity +20, measured +15, narrower than the row +5. Highest wins.
- **The bubble hugs the text.** A new `BubbleDrawable` reads the view's `Layout` and draws the rounded rect over the
  union of its line rects, grown by the inset, so a match_parent text view no longer produces a full-width bar and
  the row's own alignment is untouched. Nothing is centred by us.
- **Padding defaults to 8dp** when the JS omits `padding`, and an explicit `0` is treated as the default too
  (0 is what looked tight). Same native method names, same JSON keys: the JS half needs no change.
- **Diagnostics.** For the first 3 bound messages the plugin logs every candidate: class, score, why it scored,
  size, alpha, gravity and text, plus which one won. The 0.1.0 build logged one line per first message naming the
  class it bubbled (`com.z3em99.message-bubbles: hooked message <id> -> <class>`); that line alone identifies the
  duplicate if a log from that build is still on the phone.

`bash build.sh` reproduces both from scratch (same hashes on a second run).

## Toolchain

Installed under `$HOME` (not persistent across environment rebuilds; `build.sh` reinstalls):

- Temurin JDK 25.0.5.1 (`api.adoptium.net` latest 25 GA), used as `JAVA_HOME`
- Android `cmdline-tools` 11076708, platform-tools 37.0.3, `platforms;android-36`, `platforms;android-37.0`,
  `build-tools;36.0.0`, `build-tools;37.0.0`
- Gradle 9.6.1 fetched by the repos' own wrapper
- Community repo pins AGP 9.1.1 / Kotlin 2.4.10 / compileSdk 36 / javaVersion 25; d8 runs with `--min-api 24`

## The API blocker: solved, not stubbed

`settings.gradle.kts` of the community repo resolves `app.valenced:api` from GitHub Packages, which needs
credentials we do not have (confirmed 401). **No stubs were written.** `github.com/Valenced/valenced` is public,
so the real API module was built from source at tag `api@1.0.0` (exactly the version the community repo pins):

```
git clone --depth 1 https://github.com/Valenced/valenced
git fetch --depth 1 origin refs/tags/api@1.0.0:refs/tags/api@1.0.0
git checkout tags/api@1.0.0
./gradlew :core:publishToMavenLocal :android:api:publishToMavenLocal
```

That publishes `app.valenced:api:1.0.0`, `app.valenced:core:1.0.0` and `app.valenced:core-android:1.0.0` to `~/.m2`.
The only edit to the community repo is in `settings.gradle.kts`: the GitHub Packages repo block is replaced with
`mavenLocal()`. Everything else, including the `dexJar` task that runs d8, is upstream code unchanged.

Note: Valenced 1.4.1 ships apiVersion 1.1.0 and HEAD is 1.4.3. Building against 1.0.0 is the conservative choice
(the community repo's own pin); the symbols used here all exist in 1.0.0 and still exist in 1.1.0.

## What the jar does

`com.z3em99.messagebubbles.MessageBubbles` (entry class, static `PluginBuilder` val `messageBubbles`):

- `start`: creates `BubbleHooks`, registers two native methods, logs one line.
- `stop`: unhooks, restores original backgrounds.

`BubbleHooks`:

1. Loads `com.discord.chat.bridge.Message` and reads its `id` field (same technique as message-logger).
2. Finds `MessageView.setMessage` with DexKit: `declaredClass(...) + usingEqStrings("message", "messageContext", "eventHandler")`
   (same query as message-link-preview).
3. After each bind, walks the `MessageView` subtree for `TextView`s, picks the message body, and sets a
   `GradientDrawable` (fill colour, corner radius, optional stroke, optional padding) as its background.
4. Repaints every wrapped view when JS pushes a new style.

JS contract (native method names, namespaced by the plugin id like other plugins):

```ts
callNativeMethodSync('com.z3em99.message-bubbles.setStyle', [JSON.stringify({
  enabled: true, color: '#5865F2', radius: 16,
  strokeColor: '#00000000', strokeWidth: 0, padding: 0,
})])
callNativeMethodSync('com.z3em99.message-bubbles.clear', [])
```

`color` / `strokeColor`: `#RRGGBB`, `#AARRGGBB` or a packed int. `radius`, `strokeWidth`, `padding`: dp.

## Guesses and unverified points (nothing here was tested on a phone)

- **`Message.content` field name is a guess.** message-logger proves `id` and `textColor` are not obfuscated, so
  `content` probably is not either; the code handles it being absent.
- **Which view is "the content view" is a heuristic.** Exact match on the content string first, then a 24-character
  substring match, then the longest `TextView` in the row. Discord rewrites markdown/mentions/emoji before drawing,
  so the fallback is expected to do most of the work. On a row where the author name is longer than the message
  (short messages in servers), the name could get the bubble.
- **`MessageView` is assumed to be a `ViewGroup`** (message-link-preview casts it to one).
- The bubble wraps the text view only, not the avatar/name block, and sets no margins. Padding defaults to 0 so the
  row's layout is untouched; a nonzero `padding` may clip or overlap because the chat list is measured natively.
- Repaint on style change hops to the main thread; if the hook is not on the main thread the first paint could be
  applied off-thread. Not observed, not tested.
- If the host build's `MessageView.setMessage` does not match the DexKit query, `start` throws
  "MessageView.setMessage not found" and the plugin shows a start error. That is the failure mode to look for in a log.
- Not built: the JS half, the settings UI, the packaged zip. `manifest.json` here is version 0.1.0 with no
  `dist.script`; a real package needs the JS half and a version above the installed 1.0.18.
