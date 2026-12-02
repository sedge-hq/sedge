---
'@sedge-hq/sedge': patch
---

Ask any of your agents to set sedge up, from your phone too: "make an agent for my CI", "install
the github package and watch my repo". They can create, change and remove agents, install
packages from npm, and connect, change and remove signals. Every such call waits for your approval
and says everything it would do, and you type any secret yourself as you approve, in the desktop
app or with `/sedge approve` in the terminal. A run woken by outside content never may. Approval
requests in the terminal and the app now show the whole call, not its first lines, and Enter on an
empty hidden field no longer closes it.
