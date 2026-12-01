---
'@sedge-hq/sedge': patch
---

Notifications: sedge tells you when an agent messages you, a tool call waits for your answer,
background work or a timer finishes, a goal is met or blocked, or something goes wrong (a channel
or signal ends or keeps failing, an account needs signing in again, the budget runs out). The TUI
shows them in the chat and answers held tool calls with `/sedge approve <id>` and
`/sedge deny <id>`; while no desktop app is open, the daemon pops them up as OS notifications
(macOS, Linux with `notify-send`, Windows), and the TUI sends a terminal notification for what
nothing else pops up. A message a channel already delivered doesn't pop up again. `notifications`
in config.json turns each kind, OS pop-ups and terminal notifications on or off, and an agent's own
`notifications` mutes or changes them for its notices alone. Apps hear them
through the new `WatchNotices` request, which replays the recent ones on reconnect.
