---
'@sedge-hq/sedge': patch
---

`sedge start --service` starts sedge at login on Windows too (the user's Run key, run hidden), and
`sedge stop` removes it. The desktop app on Windows no longer freezes a few seconds after it
starts (its connection to sedge waited on itself: no clicks, no tray, no reopening the window),
offers start at login there, words things for Windows ("this PC", the notification area, Ctrl
shortcuts), and logs the display's scale and size and each step of reopening its window. Its
uninstaller no longer starts the app: it stops the sedge inside it, closes it and removes it, and
works silently.
