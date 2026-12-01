---
'@sedge-hq/sedge': patch
---

Agents can have settings of their own, each falling back to sedge's when unset: `permissions` (key
by key over sedge's), `limits` (their own runs per hour and subagents, and a daily budget of their
own that pauses only their automated work), `thinking`, `triageModel`, `tools` and `mcp` (which
tools and MCP servers they may use; one they may not isn't offered to the model and is refused by
name), and a `workspace` their events, timers and posted messages work in, writable in the
sandbox. `create_agent` and apps (`SaveAgent`, `Agents`) set and show them, and they apply without
a restart. `permissions` and `triageModel` are now read again when config.json changes too, so
they no longer need a restart either.
