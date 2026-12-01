---
'@sedge-hq/sedge': patch
---

The macOS binaries are signed with a Developer ID and notarized by Apple (once the release has its
certificate), so the keychain and firewalls such as Little Snitch know sedge across updates
instead of asking again after each one.
