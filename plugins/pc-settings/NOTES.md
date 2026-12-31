# PC Settings — notes for the next build

## What it does

Adds rows to Discord's own server settings page, each in the category it belongs
to. The rows are added by wrapping the landing screen the settings modal draws
(the modal's `screens.LANDING.render`), which is the way nexpid's app-directory
plugin does it for Revenge: patch the settings modal, then inject rows into the
groups it returns. There is also a fallback that wraps the landing component
itself if a build does not hand out its screens.

| Row | Category | What it opens |
|---|---|---|
| Soundboard | Expressions | The app's own `SOUNDBOARD` screen |
| Access | People | `https://discord.com/channels/<guild>/settings/access` in the browser |
| App Directory | General, right after Integrations | `.../settings/app-directory` in the browser |
| Community Overview | Community | The app's own `COMMUNITY` screen |
| Server Insights | Community | The app's own `ANALYTICS` screen |
| Onboarding | Community | `.../settings/onboarding` in the browser |
| Delete Server | General (danger row) | The app's `OVERVIEW` screen, where the delete row lives |

Screens are opened through the guild settings module that dispatches
`GUILD_SETTINGS_OPEN`: `modules/guild_settings/GuildSettingsActionCreators.tsx`,
`open(guildId, section)`. No native code.

## Why some of these open in a browser

Checked in the decompiled Android bundle (358.6/358.7; his build is 358.15):

- Soundboard, Community Overview and Server Insights are registered screens in
  `modules/guild_settings/native/GuildSettingsModal.tsx`, so they open in the app.
  Soundboard is also drawn on the landing already, behind
  `SoundboardMobileCreationExperiment`; the plugin skips its own row when the
  app's row is there.
- Access, App Directory and Onboarding are not registered screens. The app ships
  a WebView, but nothing in the Valenced plugin API reaches it, and the app's own
  web handoff opens the external browser. The one plugin that draws web pages
  inside the app (bleelblep's Pocket Browser) ships a native half.
- Delete Server has no screen of its own. It is `renderDeleteGuild()` inside
  `GuildSettingsModalOverview.tsx`, a danger row that calls
  `GuildSettingsActionCreators.deleteGuild`.

## Deliberately not here

**Server Web Page.** There is no mobile screen and no server settings page to
send anyone to, so there is no row. This is the only item from the request that
is left out, and it is left out because nothing exists to open, not because it
was forgotten.

**An in-app App Directory page.** nexpid built one as a React Native page on
Discord's API. That is a separate plugin if it is ever wanted.

## Rules this build keeps

- Nothing reads the client at module scope; every lookup is lazy and inside a
  try, `start` never throws, and every row handler is guarded.
- The plugin's own settings page is Copy log and nothing else.
- No music, no audio.

## Version

1.0.0.

## The shipped file's shape (1.0.1)

1.0.0 shipped a module with `export default` and the client refused it:
"export declaration must be at top level of module" while resolving the plugin
options. The client evaluates a plugin script as a function body, so the shipped
`index.js` must carry no export or import statement at all.

`js/index.ts` is the source (`export default plugin({ ... })`).
`build-pc-settings.mjs` turns it into the shipped file the way the CLI does:
one IIFE, `(function(e){ ... e.default = plugin({ ... }); return e })({})`,
whose completion value is the exports object. That is the same shape as the
working plugins in the pool, e.g. com.z3em99.jump-to-date@1.0.1's index.js.

The packaged index.js is that built file, and it is checked two ways before it
ships: `new Function(code)` parses it as a function body (which is exactly what
failed for 1.0.0), and `vm.runInThisContext(code)` evaluates it and gives back
`{ default: plugin }`.

## 1.0.2 instrumentation

1.0.1 hooked the settings modal and wrapped the landing screen, and both logged
success, but no rows appeared on his phone. 1.0.2 logs what the wrapper is
actually asked to draw so the next log says which of the three it is: the
wrapper never called, called with something else, or called and the rows
dropped.

Log lines to look for, in order:
- `PC Settings 1.0.2 started`
- `server settings modal hooked` then `server settings landing wrapped`
- `render 1: tree is <name> with N child(ren)` - the wrapper ran
- `render 1: K row group(s) found, M row(s) added` - what it found and added
- `group "Title": first row has no component` / `row component is ..., not a plain function`
- `landing component hooked as a fallback` and `fallback: ...` if the modal path is not used

If `server settings landing wrapped` appears but no `render 1:` line ever does,
the screen the app draws is not the render function we wrapped.

Also fixed in 1.0.2: the row component is no longer required to be a plain
function (Discord's TableRow can be a memo object, which was bailing out of the
injection), icons are taken from a sibling row's icon component, and the version
in the log line now comes from a constant instead of a stale literal.

## 1.0.3 where the rows are added now

The 1.0.2 log settled it: the settings modal's `screens.LANDING.render` hands
back the landing *element*, not the rows the landing draws ("render 1: tree is
GuildSettingsModalLanding with 0 child(ren)"). Wrapping it can never see a row
group.

1.0.3 adds the rows where they are made: it patches the JSX runtime
(`valenced.react.ReactJSXRuntime`, jsx and jsxs), the same way message-reminders
in this repo does, and when a row group is created while a server's settings are
open, the rows are appended to it. `settingsOpen()` is `GuildSettingsStore.
getGuildId()` returning a guild id, so nothing outside server settings is
touched, and the group match is by the keys of the rows already in it.

Log lines to look for now:
- `PC Settings 1.0.3 started`
- `hooked the jsx runtime (jsx)` and `hooked the jsx runtime (jsxs)`
- `1 row(s) added to "Expressions"` and the same for each group that matched
- `jsx runtime not found` if the runtime module is not reachable

## 1.0.4 every row opens in the app, and Delete Server sits last

No browser anywhere. The three that had no screen of their own now open the
nearest native screen that carries the same settings:

| Row | Opens |
|---|---|
| Access | `SECURITY` (join protection, verification, who can get in) |
| App Directory | `INTEGRATIONS` (the server's apps) |
| Onboarding | `COMMUNITY_INTRO` (the community welcome screen) |

Delete Server is no longer a row inside a group. It is its own group appended
after the last group on the landing, so it is the last thing on the page, and
it has no subtitle - the label is just "Delete Server" and it opens `OVERVIEW`.

## 1.0.5 back to the 1.0.3 matching code

1.0.4 added no rows at all. I could not prove from his log which change did it,
so 1.0.5 restores the 1.0.3 source and changes only these things:

- Access opens `SECURITY`, App Directory opens `INTEGRATIONS`, Onboarding opens
  `COMMUNITY_INTRO`; all three are section values now, and the browser code
  (`openWeb`) is deleted.
- Delete Server is out of the row list: no subtitle, no mention of Overview, and
  it is placed by a second, separate jsx hook that appends its own group after
  the last group on the page.
- The version string.

`maybeInject`, `addToGroup`, `isRow`, `childrenOf`, `settingsOpen`,
`hookRuntime`, `makeRow`, `pickIconComponent` and `iconFor` are byte-identical
to 1.0.3, which is the build that worked on his phone.

## 1.0.6 one patch on the JSX runtime, two steps inside it

1.0.4 and 1.0.5 both added nothing. The cause was the second patcher.after on
the same jsx/jsxs: on this runtime a second after-patch on the same property
replaces the first, so the row injection was gone and only the Delete Server
placement was left.

There is now exactly one patch per jsx/jsxs, and its callback does two steps,
each in its own try/catch:
1. maybeInject - the 1.0.3 row injection, untouched.
2. maybeAddDeleteGroup - appends the single Delete Server group after the last
   group.

Hooks in the plugin, and what each does:
- jsx / jsxs (one patch each): rows into their groups, then Delete Server last.
- GuildSettingsModal.default: logging and wrapping the landing screen (no injection).
- GuildSettingsModalLanding.default: the fallback path, separate module.

## 1.0.7 diagnostic

1.0.6 logged one hook per key and added nothing, so the patch may not be landing
on the function the app calls. 1.0.7 logs the target and what the hook sees:

- `jsx target: finder (constructor=..., isReactRuntime=...)` or
  `jsx target: react runtime (...)` - which object was chosen and how.
- `hooked the jsx runtime (jsx) via <how>` - one per target per key.
- `probe N: type=... kids=N labelled=N first=...` for the first 20 jsx/jsxs
  calls while a server's settings are open - whether groups are being seen at
  all, and what shape they have.

Both targets are patched when the finder result is not the React runtime, and a
WeakSet makes sure an element is only ever injected once, so patching both
cannot double the rows.

## 1.0.8 what the settings list is made of

Logging only. While a server's settings are open, every element with two or more
children is logged as `shape N: type=... kids=N` with one line per child
(`child i: type=... labelled=yes|no key=...`), up to 60 of them, and the first
three elements whose children are all labelled are logged the same way. That
shows whether rows are memo-wrapped, where the label sits, and what the group
element's type is called in this build.

## 1.0.9 the mechanism that a published plugin uses

nexpid/RevengePlugins app-directory, src/plugins/app-directory/src/stuff/patcher.ts:
it patches the settings modal and then patches the `type` of the element the
landing returns (`after("type", main, ...)`), so its callback receives the tree
the landing component renders.

1.0.9 does the same and nothing else:
- The jsx/jsxs hook, the probes and the second placement hook are gone.
- `screens.LANDING.render` is wrapped; the element it returns has its `type`
  patched, and the callback runs the existing injectRows on the rendered tree.
- injectRows is the 1.0.3 matching code, plus one step: when it reaches the
  element whose children are the groups, it appends the single Delete Server
  group below them.
- hookLanding (patching the landing module itself) stays as the fallback.

Log line that proves placement: `landing type patched`, then
`row(s) added to "<group>"` per group and `Delete Server added below every group`.

## 1.0.12 the screens the client really has

- The modal's `props.screens` is read when it renders and logged once as
  `screens: <keys>`. That list is the ground truth for what can open.
- A row whose section is not in that list is left out, and the log says
  `no screen for <key>; that row is left out`. A press on such a row (if it
  somehow exists) logs `no screen for <key>` and shows a toast instead of
  pretending to open.
- Community Overview, Server Insights and Onboarding are only added when the
  guild's features include COMMUNITY (`community: yes|no` in the log).
- The 1.0.11 Delete Server placement is unchanged, both paths.

## 1.0.13 the rows he asked for, and the route that actually navigates

Rows, in his order: Soundboard (SOUNDBOARD), Access (SECURITY), App Directory
(INTEGRATIONS), Safety Setup (MODERATION), Community Overview (COMMUNITY),
Server Insights (ANALYTICS), Server Web Page (GUILD_SPACE). Onboarding is gone.
Community Overview and Server Insights are hidden unless the guild has
COMMUNITY.

Delete Server is last: it is added to the Overview group first, then lifted out.
Two attempts in order: its own group below every group (`Delete Server below
every group`), else the end of the last group (`Delete Server at the end of the
last group`). If both fail it stays in Overview, so it never disappears.

Pressing a row uses the settings navigator's own `pushScreen` when the landing
exposes it (`pushScreen: yes` / `pushScreen: no` in the log), and falls back to
the guild settings action creators (`pressed <key> via open`).

## 1.0.14 Delete Server at the bottom of Community, a delete row that works, and the reload prompt

Delete Server is now the last row inside the Community group. Its own group and
the whole placement pass are gone. When the server has no Community feature the
app draws no Community group, so the row goes to the end of the Overview group
instead - it is never missing. The log says which: `Delete Server at the bottom
of Community` or `Delete Server at the bottom of Overview`.

The delete row no longer pushes OVERVIEW, which is the screen the modal already
sits on and so changes nothing. It runs the guild settings module's own
`deleteGuild(guildId)`, the call the app's own Delete Server row makes:
`pressing OVERVIEW (delete row)`, then `pressed OVERVIEW via deleteGuild`. Every
other row logs `pushing <KEY>` before the push, then `pressed <KEY> via
pushScreen` or `via open`.

Community is read from the guild store on every render instead of once, so a
server that has just switched Community on shows the rows as soon as the app
draws its Community group. If the rows have not turned up 1.5s after the change
the app is still holding the group it built at start, so the plugin shows a
toast: `Reload the app to show the Community rows`, and logs
`the Community rows need a reload`.

## 1.0.15 the community rows follow the group, not its row keys

Community Overview and Server Insights are placed in the Community group by the
group's own name, not by the keys of the rows it already holds - his build's
Community group does not key its rows `community-overview`/`community-intro`, so
the key match never fired and the two rows were skipped while Delete Server
still landed there through the group name. Both rows need the COMMUNITY feature
and a Community group to exist. A row the app already has is still skipped, and
that is logged: `the app already has a row for <SECTION>; <label> is left out`.

The reload prompt now fires whenever Community turns on, whether or not the rows
turn up: `Community is on; asking for a reload` and a toast, 1.5s after the
change. The live re-read stays.

## 1.0.16 a short log

The log is for one open-and-press session, not for every render.

- `screens:` is logged once per app run, as a count plus the keys this plugin
  uses that are present - the full list was the bulk of the log.
- No per-render lines and no tree dumps.
- Group lines (`N row(s) added to "..."`, `Delete Server at the bottom of ...`)
  only on the first render after the settings open.
- One line per press: `pressed <KEY> via pushScreen`, `pressed OVERVIEW via
  deleteGuild`. No separate "pushing" line.
- The buffer keeps the last 60 lines.

A session of start + open + four renders + two presses comes to 16 lines.

## 1.0.17 the community rows always, and a prompt he can see

The duplicate guard is gone from Community Overview and Server Insights: both
rows are added to the Community group whatever the app already draws there, so a
missing row can no longer be the outcome.

The reload prompt no longer relies on a toast - this client does not show plugin
toasts. It tries, in order, the system alert (`ReactNative.Alert.alert`), the
client's own alert (`AlertActionCreators.openAlert`), and only then the toast,
and logs which one it used: `reload prompt via the system alert` /
`via the client alert` / `via the toast`. On top of that a row stays in the
Overview group until the app is reloaded - `Reload to show Community rows` -
and pressing it shows the alert again.

## 1.0.18 five rows and nothing that depends on Community

Final row set: Soundboard (SOUNDBOARD, Expressions), Access (SECURITY, People),
App Directory (INTEGRATIONS, Settings), Safety Setup (MODERATION, Moderation),
Server Web Page (GUILD_SPACE, Settings), and Delete Server last at the bottom of
the Community group.

Onboarding was removed in 1.0.20: COMMUNITY_INTRO opens the Community settings
screen on mobile, not the onboarding screen he meant, so the row misled.
Delete Server: bottom of Community when the server has the
feature, end of Overview when it does not.

Community Overview and Server Insights are gone, and with them the reload
prompt, the alert fallbacks and the reload row. The browser fallback (openWeb)
went too: no row uses it now.

What is left is the same navigation as before: `pushScreen` for the four screen
rows, `deleteGuild` for the delete row, one line per press, and the reduced log
from 1.0.16. A session of start + open + four renders + two presses is 16 lines.

## 1.0.22 Delete Server at the bottom of the page, whatever the last group is

With no Community group the row no longer stays in Overview, which is the first
group and put it at the top. It is added to the end of the last group the page
draws, whatever that group is, and the log names it:
`Delete Server at the bottom of "<group>"`. With a Community group nothing
changes: it is the last row of that group.

## 1.0.24 Delete Server always at the bottom of a Community group

On every server the row ends up as the last row of a group titled Community.
When the app draws one, the row is appended to it. When it does not, a Community
group is built from the last group's own element with its full props and only
the title set to Community, holding just the Delete row, and appended after the
last group. If that group cannot be built, the row goes to the end of the last
group - 1.0.22's behaviour - and never disappears.
Log: `Delete Server in the Community group` when one was built, otherwise
`Delete Server at the bottom of "<group>"`.

## 1.0.25 only the landing's own list is touched

The rows are no longer added group by group as the tree is made. The plugin now
acts on one element only: the settings list itself - a container with at least
two groups of rows, one of which holds the app's Overview row. Discord's own
setup screens (the "Keep your community safe" flow, for instance) have groups of
rows but no Overview row, so they are never touched.
Each container element is remembered, so one render cannot add a row twice, and
the delete placement runs once per list. That is also why
`Delete Server in the Community group` can no longer repeat.
