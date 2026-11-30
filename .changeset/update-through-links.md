---
'@sedge-hq/sedge': patch
---

`sedge update` updates an install whose home is reached through a link (on macOS, anything under
`/var` or `/tmp`), instead of saying it's up to date because it took the install for a source
checkout.
