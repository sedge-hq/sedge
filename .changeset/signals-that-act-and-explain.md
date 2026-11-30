---
'@sedge-hq/sedge': minor
---

Signals can do more on their own, and say why they did or didn't wake the agent:

- `reaction`: a fixed response with no model and no cost: set named values, send a message, or
  run a command you wrote (the event reaches it only as data in its environment). `wake: true`
  also wakes the agent.
- `once` turns a signal off after the first event that gets through, and `until` at a time (`1h`,
  or a date). `update_signal` turns one back on with `enabled`. Schedules (`set_timer`) take an
  `until` too.
- `thread: "own"` handles a busy signal in a conversation of its own, apart from its agent's.
- `signal_events` shows what became of a signal's last events (which filter stopped each,
  throttled, its reaction, triage's call, the run's answer), and `test_signal` walks an event
  through a signal without doing anything. `sedge doctor` checks the whole setup.
- Packages can declare actions the daemon's agent calls with the new `act` tool, behind your
  permissions: `mqtt`'s `publish` and `slack`'s `post`.
- Photos, documents and voice notes you send on Telegram or Slack are saved in the workspace and
  given to the agent, which can look at images.
