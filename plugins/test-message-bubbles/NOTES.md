# Test (com.z3em99.test-message-bubbles)

A copy of Message Bubbles 1.2.64 under its own id, for the Custom Text Color scope experiment.
Message Bubbles itself is untouched.

## What this build changes

**Custom Text Color gets a scope.** The custom colour is a shader on the message's own paint, so it
covers whatever colour the row already carried - including the role colour another plugin set for
that author. That is why a user with a role colour saw no role colour once she set a custom one, and
why Role Text Color looked like it had stopped syncing: its colours were there, under our shader.

- New row in the Custom Text Color sheet: **Applies to**, with **My messages only** (the default) and
  **Everyone**. The choice is stored with the rest of the settings and sent as `textScope`.
- The native half honours it in `applyTextGradient` and `refreshGradients`: with `mine`, only the
  reader's own messages are painted, and another author's row keeps the colour it already had.
  `everyone` paints every message, which is what the plugin did before.
- The gradient itself is untouched: same two stops, same shader, same width handling.
- `TextScope.kt` holds the decision as plain Kotlin so it is checked on a JVM, not on a phone.

## Identity

Own id `com.z3em99.test-message-bubbles`, package `com.z3em99.testmessagebubbles`, entry class
`com.z3em99.testmessagebubbles.TestMessageBubbles`, and the five native methods registered under the
new id. The jar is a real Kotlin compile of this source, not a patched dex.

## The script

The JS is the bundle Message Bubbles 1.2.64 ships, carried over with the edits listed in
`js/PATCHES.md`: the identity strings, the scope row and payload key, a lazy hairline read, and a
start that cannot throw. It already read every client module through a lazy proxy, so nothing is
read from the client while the client evaluates it.

## Checks

    node harness/run.mjs                     # the page, the scope, and a hostile client
    harness/dex-check.sh pkg/plugin.jar      # package, entry class, ids, no old identity

and, on a plain JVM, `check/TextScopeCheck.kt` compiled against `TextScope.kt`:

    all scope checks passed
