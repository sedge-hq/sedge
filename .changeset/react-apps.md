---
'@sedge-hq/sedge': minor
---

Apps are React now: sedge writes them with shadcn/ui on ui-sdk, Tailwind, TanStack Router and Table, Recharts and its own parts (a header, stats, cards side by side, a table with filters and search), and builds them with Bun when they're saved, so they come out aligned whichever model writes them. An app that doesn't build goes back to sedge with the file and line before you're asked. Once it's open beside the chat, sedge checks its layout at its width, 700 and 400 points (things past the edge, cut-off text, overlapping or misaligned blocks, script errors) and fixes what it finds. An app's bar shows when it was updated, its Sources (where each part of its data comes from, how it stays current and what it holds), its History (every version sedge saved, and going back to one), and exports its records as CSV or JSON or the page as HTML. sedge ships shadcn's skill beside ui-sdk's.
