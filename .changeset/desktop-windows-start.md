---
'@sedge-hq/sedge': patch
---

The desktop app opens its window on Windows again: it no longer tries to bind Ctrl+Q (Windows and
Linux keep it for quitting), and it keeps its settings, drafts and titles in its own data folder
(`sh.sedge.desktop`), the one it may write, on every system. Moving, renaming and deleting chats
works in a release build too.
