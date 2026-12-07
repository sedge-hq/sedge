---
'@sedge-hq/sedge': patch
---

On Windows, sedge no longer flashes console windows: opening the browser, a command the agent runs, an MCP server or a model on this computer each opened a console window that closed again at once. The daemon now starts with a console of its own that has no window, which everything it runs shares, and closing the terminal you ran `sedge start` in still leaves it running.
