---
'@sedge-hq/sedge': patch
---

A command you run with `!` can ask you things: `!sudo …`, `ssh`, `npm init`, a script's `[y/N]`. In
the desktop app its block has a line to type in while it runs; in the terminal a dialog opens when it
asks. A password is hidden and goes to the command only: never to the model, the chat or a file.
Commands the agent runs still can't ask. Not on Windows yet.
