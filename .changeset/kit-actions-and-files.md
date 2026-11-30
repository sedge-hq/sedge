---
'@sedge-hq/kit': minor
---

Kinds can declare `actions` the agent calls (each with a description, typed `input` fields and a
`run`), and hand over files that came in: `kit.save(name, bytes)` keeps one and gives its path,
for a message's or happening's `files`.
