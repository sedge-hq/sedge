---
'@sedge-hq/sedge': minor
---

Packages can ship workflows: `defineWorkflow` in `@sedge-hq/kit` says what a workflow asks for and builds its graph, and a package lists them under `"workflows"`. After `sedge install`, the desktop app's New workflow offers them, and sedge can add one in the TUI; you see it before it's saved.
