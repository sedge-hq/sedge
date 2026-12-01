---
'@sedge-hq/sedge': minor
---

Signals can wait out a burst: `debounce` holds events until the signal has been quiet for a while,
then wakes the agent once, with the last event (or every event, with `keep: all`), so editing a
folder is one run, not dozens. `changes` lets through only a new value (a sensor repeating
"closed"), and `per` gives each topic or path its own `throttle`, `debounce` and `changes`.
