---
'@sedge-hq/sedge': patch
---

On macOS the desktop app's Dock icon goes when you quit the app, while sedge keeps running: it's no
longer part of the app. With sedge set to start at login, only that one runs; after an update the
app's chat could start a second one. An older sedge (a terminal one beside the app, say) no longer
takes the place of a newer one that's running. A keychain that's busy for a moment as sedge starts no
longer leaves your channels and signals without their tokens ("Missing key at ["token"]").
