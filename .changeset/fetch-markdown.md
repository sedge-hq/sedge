---
'@sedge-hq/sedge': patch
---

`web_fetch` asks for Markdown first (`Accept: text/markdown`), so a site that serves its pages as
Markdown for agents sends them as they are, instead of sedge converting their HTML.
