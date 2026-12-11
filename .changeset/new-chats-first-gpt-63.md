---
'@sedge-hq/sedge': patch
---

pi 1.10.0 (and pi-durable with it): GPT-6.3 Astra on OpenAI and ChatGPT sign-ins, and pi's fixes
since 1.8.0. In the app, the default for new chats comes first under Settings → Models and on the
Models page, and its thinking level shows what's set instead of "Default thinking". After the app
updates, it restarts its own sedge into the new version even when that sedge had restarted itself
before, so what the update added works at once instead of failing with "Unknown request tag".
