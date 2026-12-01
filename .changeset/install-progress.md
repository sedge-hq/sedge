---
'@sedge-hq/sedge': patch
---

The agent's `install` and `uninstall` tools show what they're doing while they run ("Installing
@sedge-hq/local…" with the time so far and the package manager's last lines), in the terminal and
in the desktop app, then what was installed or the error. They never wait on a prompt, and give up
with a message after five minutes instead of hanging. `disconnect` says it's disconnecting. In the
desktop app, an answered confirmation shows the answer and then the tool's live status: working
with the elapsed time, then done, or the error with Try again.
