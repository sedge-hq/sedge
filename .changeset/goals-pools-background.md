---
'@sedge-hq/sedge': minor
---

Agents can keep at a job until it's done: `set_goal` (and `/goal` in the TUI) wakes them round after
round until a cheap judge says the goal is met or they need you. `subagents` starts a pool of
helpers in stages, with a separate checker for each result, one retry for a failed one and a check
of the whole, and reports once. `run_in_background` starts a long command and wakes the
conversation when it ends.
