---
'@sedge-hq/sedge': minor
---

The manual: sedge carries its docs, cut into parts (each section, and each setting, command and
tool). `sedge manual <words>` prints the parts that answer them, and `man sedge` shows the commands
and the configuration as a man page (the install script puts it in `~/.sedge/share/man`; npm
installs it with the package). The agents in the TUI and in the daemon look things up with a new
`manual` tool, which also knows the settings and actions of the channels and signals you've
installed, so they answer from the docs instead of guessing.
