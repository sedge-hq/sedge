---
'@sedge-hq/sedge': patch
---

`/sedge` works in the desktop app's chat: a tab opens its page (Activity, an agent's page or
Memory), `status`, `run`, `tell`, `approve`, `deny` and `stop` do what they do in the terminal and
say so in the chat, and `help` (or a word it doesn't know) shows the commands as a table; the
terminal and the app share one list of them. An empty conversation shows a few short suggestions,
fitted to what's connected, that put a first message in the composer. Text laid out in columns
shows in a monospace font.
