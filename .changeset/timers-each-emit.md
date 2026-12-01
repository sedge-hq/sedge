---
'@sedge-hq/sedge': minor
---

Timers can fire each time sedge starts (`startup`), and one that came due while sedge was off now
says it's late. A signal with `thread: "each"` handles every event in a fresh conversation. From a
terminal, `sedge emit <signal> <text>` hands a signal an event as if it had reported it, and
`sedge events <signal> -f` follows what becomes of its events.
