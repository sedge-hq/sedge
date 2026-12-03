---
'@sedge-hq/sedge': patch
---

The desktop app's update check no longer fails with "HTTP 404" while a new version is being built.
A version becomes the latest release once its desktop apps are attached, so until then the app, the
installer and the download links get the one before; npm has the new one first. A check that does
fail says what to do about it in Settings, instead of showing an address and a status code.
