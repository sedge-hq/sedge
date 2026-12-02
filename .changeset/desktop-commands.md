---
'@sedge-hq/sedge': patch
---

In the desktop app, holding an arrow key keeps moving through a list, `/` and `/model` list
everything instead of the first few, and commands, models and chats match loosely (`/model op55`
finds Claude Opus 5.5). pi's commands that only worked in the terminal now work in the app too:
`/login`, `/logout`, `/settings`, `/scoped-models`, `/mcp`, `/reload`, `/share`, `/import`,
`/trust`, `/hotkeys`, `/changelog`, `/bug` and `/quit`. `/tree`, `/fork`, `/resume` and `/session`
open lists and readable text instead of raw data.
