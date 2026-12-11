---
'@sedge-hq/sedge': patch
---

The desktop app: Models → New chats (and Settings → Chat) sets what a new chat starts on, model and
thinking level, saved as pi's default so the TUI's new sessions use it too. An open chat that's still
empty moves to it at once, so a new chat no longer needs the app restarted to show it.
