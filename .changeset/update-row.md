---
'@sedge-hq/sedge': patch
---

The desktop app's Settings no longer say "You have the latest" when a newer version is out. That
row asked the sedge inside the app, which doesn't check, because the app updates it; now it's there
only for a sedge installed from the terminal. A check that fails, with no network say, says so, in
Settings and in `sedge update`, instead of "up to date".
