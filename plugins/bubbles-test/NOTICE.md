# Notices

## Speech Bubbles, by bleelblep: approach credit

Drawing a message bubble in a custom Android `View` with `Canvas`, `Paint` and a rounded path is the
approach used by Speech Bubbles, by bleelblep:

- https://github.com/bleelblep/bleel-bazinga-repo/tree/main/plugins/speech-bubbles

Speech Bubbles is licensed under GPL-3.0. This plugin carries no code from it. The bubble drawing
here (`BubbleView.onDraw` in `ChatBubblesPlugin.kt`) was written from scratch, so the credit above is
for the approach, not for copied source, and this plugin is not a derivative of it.

What Speech Bubbles does not have, and what this plugin adds, is the system window: `WindowManager`,
`TYPE_APPLICATION_OVERLAY`, the "Display over other apps" check and the drag handling. Speech Bubbles
draws only inside Discord's own window.
