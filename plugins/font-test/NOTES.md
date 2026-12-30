# Font Test (com.z3em99.font-test)

Every font an installed plugin brings, with the languages each covers and a word you type drawn in
the font. Own fonts come from `js/fonts.ts` and are registered with the Themes API one at a time, on
the row that needs them; packs other plugins registered are read off the Themes plugin's store.

## 1.0.6: nothing throws while the client is loading us

The client catches a throw out of a plugin's script while it is being evaluated, and calls the
plugin's own disable(), which writes ENABLED out of the active slot: the plugin is then off on every
reload and cold start until it is turned on by hand. That is the reload bug reported for this plugin.

Two things in this script could throw at evaluation, both now fixed without changing what the page
does:

- `class Guard extends Component` ran at module scope, so a client whose `react` module was not up
  yet threw "Class extends value undefined" while the client was evaluating the script. The class
  now extends `Component` when it is there and a plain stand-in when it is not.
- `StyleSheet.create(...)` also ran at module scope. It goes through `makeStyles`, which returns the
  plain object when the client's StyleSheet is not there.

The build (`build.mjs`, added here) reads every client module inside its own try, so a module that is
missing, not up yet, or throwing on read leaves the name undefined instead of taking the script down.
The module paths are the same ones the published bundle uses (`valenced.react.React`,
`valenced.react.ReactNative`, `valenced.react.ReactJSXRuntime`, `valenced.components.Page`,
`valenced.discord.flux`, `valenced.modules.native`, `valenced.plugins.constants`).

`harness/run.mjs` draws the page against a fake client and proves it still renders and still asks
for its font families, and that the script evaluates and exports its component with a client whose
modules all throw on read, and with a client that has no modules at all.

## Building

    node build.mjs        # writes index.js
    node harness/run.mjs  # draws the page against a fake client

## 1.0.7: the jsx runtime is read when a page is drawn, not when the script loads

The client evaluates the script as one expression, and its jsx runtime is an `export let` in
@valenced/react that stays undefined until Discord's own jsx runtime module is found. 1.0.6's bundle
read `valenced.react.ReactJSXRuntime` at the top of the module, so the value it captured was frozen -
undefined if the module was not up yet at that instant.

Now nothing is read at load:

- The bundle's only client read is `jsxRuntime()`, an arrow function that reads
  `valenced.react.ReactJSXRuntime` when an element is drawn, inside a try.
- `js/client.ts` reads react, ReactNative, Page, Stores, the native bridge and the plugin constants
  on demand, through `atPath`, each read guarded.
- The page's components (`Text`, `View`, `Pressable`, `ScrollView`, `TextInput`, `Image`, `Page`),
  the hooks and the error boundary's base class are all resolved when the page renders.
- `StyleSheet` is read when the styles are made; without it the styles are the plain object.

The harness proves the order the client uses: the script loads while the jsx runtime is still
undefined and reads it zero times during evaluation, the runtime then arrives, and the page draws its
20 lines and asks the native side for its 6 font families. It also proves the script evaluates on a
client whose modules all throw on read, and on a client with no modules at all.
