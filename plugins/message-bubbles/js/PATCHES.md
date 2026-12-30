# What is in the 1.2.65 bundle

`js/index.js` is Message Bubbles 1.2.64's bundle with three additions and the version fallback, and
nothing else. A chunk diff against the 1.2.64 bundle shows exactly these four places:

| Place | Change |
|---|---|
| defaults | `textScope:"mine"` |
| style payload | `textScope:A.textScope==="everyone"?"everyone":"mine"` |
| Custom Text Color sheet | an "Applies to" row above the From/To control: the value reads "My messages only" or "Everyone", and a two-option control whose onChange is `j({textScope:o})` |
| version fallback | `return"1.2.64"` -> `return"1.2.65"` |

The test copy's bundle also carried two boot-hardening changes that 1.2.64 does not have (three lazy
`borderTopWidth` getters, and a wrapper that catches a throw out of `start`). Both were deliberately
left out here, so this bundle is 1.2.64 plus the scope.
