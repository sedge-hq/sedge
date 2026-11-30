---
'@sedge-hq/sedge': patch
---

Updating through npm, bun or pnpm is safer: sedge waits until npm shows this machine's binary at
the new version, moves the running `sedge.exe` aside on Windows (which won't replace a running
program), asks npm for fresh metadata, and checks afterwards that both the launcher and the binary
are installed, or says how to fix it, instead of reporting an update that left the binary out.

The install script sets up tab completion: it writes the scripts for zsh, bash and fish, and asks
before adding sedge to your PATH and completion to your shell's startup file (once; running it
again adds nothing twice). sedge rewrites the scripts after each update, so new commands complete.
