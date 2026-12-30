# What was edited in the shipped bundle

The JS here is Message Bubbles 1.2.64's `index.js` (which is the Test plugin 1.0.17 page carried
under that identity) with these edits and nothing else.

## Identity

| From | To |
|---|---|
| `com.z3em99.message-bubbles.{setStyle,clear,status,noteRows,log}` | `com.z3em99.test-message-bubbles.…` |
| `"Message Bubbles"` (page title, error title) | `"Test"` |
| `"\u2039  Message Bubbles"` (sheet back rows) | `"\u2039  Test"` |
| `"Message Bubbles: nothing logged yet."` | `"Test: nothing logged yet."` |
| `` `Message Bubbles ${…} started` `` | `` `Test ${…} started` `` |
| `return"1.2.64"` (version fallback) | `return"1.0.0"` |

## The scope

- Defaults gain `textScope:"mine"`.
- The style payload gains `textScope:A.textScope==="everyone"?"everyone":"mine"`.
- The Custom Text Color sheet gains a row above the From/To control: label "Applies to", value shown
  as "My messages only" or "Everyone", and a two-option control whose onChange is
  `j({textScope:o})`.

## Nothing read from the client while it loads

Three style entries read `cA.hairlineWidth` while the module was being evaluated, which is a read of
the client's StyleSheet at load. They are now getters that read it when the style is first used, and
fall back to `1` if it is not there.

## start never throws

The exported plugin's `start` is wrapped: a throw is caught and logged and the call returns.

## How it is laid out here

`js/index.js` is the built bundle the client loads. There is no source tree for it in this repo yet:
the page came from the Test plugin's own build, which is not in this repository.
