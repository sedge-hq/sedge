---
'@sedge-hq/sedge': patch
---

Channels and signals keep their tokens after an update. When the desktop app updated, an old sedge
could go on running without its program's files, and macOS no longer gave it the keychain:
"telegram couldn't start: Missing key at ["token"]". sedge now restarts into the new version by itself
once it's idle, and an old one that waited in the background never takes over. A token that's missing
says what to do about it.
