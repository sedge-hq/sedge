---
'@sedge-hq/sedge': patch
---

Every command has its own `--help`, `sedge dash --help` included (it used to open the dashboard),
and `sedge completions <shell>` prints tab completion for bash, zsh, fish or powershell: commands,
the dashboard's tabs and the TUI's flags. The installer now replaces the binary as a new file, so
macOS no longer kills `sedge` after an update over an older install.
