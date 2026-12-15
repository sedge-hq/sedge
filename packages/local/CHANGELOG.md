# @sedge-hq/local

## 0.4.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Receive uploads, read serial lines and meter readings, and watch for camera events. The system signal can also notice when an app opens, a network changes or a drive connects.

### Patch Changes

- [#123](https://github.com/sedge-hq/sedge/pull/123) [`834bafa`](https://github.com/sedge-hq/sedge/commit/834bafa68ce9499d3ba828d302984313b4ef4cf3) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Paste a Slack or Discord link to follow a conversation. Catch up on replies in one Slack thread after a restart. Compare up to 32 readings with different formats and thresholds on one meter. Inbox shows what changed first, even in a narrow window.

- [#122](https://github.com/sedge-hq/sedge/pull/122) [`3838673`](https://github.com/sedge-hq/sedge/commit/383867309ffdbad429fd9d756918a72e9c96896c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose live updates for a Discord channel, watch a named Bonjour device or track several readings on one meter. Inbox shows which event triggered a fixed alert while messages and notifications keep the words you chose.

- [#137](https://github.com/sedge-hq/sedge/pull/137) [`b4dfdd7`](https://github.com/sedge-hq/sedge/commit/b4dfdd7f0901de949bd34d459c5c70d37e96bcb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skip redelivered events before sending a fixed alert, starting a workflow or replacing a pending wake. Page, folder, command and MCP watches can report a change again when the same condition returns.

- [#120](https://github.com/sedge-hq/sedge/pull/120) [`caf5100`](https://github.com/sedge-hq/sedge/commit/caf5100dc543aba5f865e287b48654314935240e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Search for “site down” to get an alert when a website goes offline or recovers. Searching for “low battery” or “Slack mentions” preselects that event when you set up a new watch. Choose a different event under **Events** or keep the suggestion.
- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.3.3

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0

## 0.3.0

### Minor Changes

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `files` reports a new or changed file once it has held still for `settle` seconds (default 2), so
  one save or one download is one event, and leaves out swap, backup and temporary files, unfinished
  downloads, `node_modules` and `.git` unless `skip` says otherwise. Three new signals: `syslog`
  receives syslog from a NAS, router or server over UDP and TCP (RFC 5424 and 3164) on
  `127.0.0.1:5514`; `presence` says when a device joins or leaves the local network, by ping and the
  ARP table, with a grace time before it counts as gone; `system` reports this machine being
  unplugged or plugged in, a low battery, a disk nearly full, waking from sleep, and optionally the
  screen locking.

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.2.2

### Patch Changes

- Updated dependencies [[`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad), [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9)]:
  - @sedge-hq/kit@0.4.0

## 0.2.1

### Patch Changes

- [`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated READMEs: each package's settings, the details its events carry for sedge's `when`
  conditions, and in the kit, optional secrets and putting a happening's data in `details`.
- Updated dependencies [[`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4)]:
  - @sedge-hq/kit@0.3.3

## 0.2.0

### Minor Changes

- [`41c898a`](https://github.com/sedge-hq/sedge/commit/41c898a804b1d159d11c9edc3461637b2505da96) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `mqtt` and `webhook` events carry their data as details (`topic` and `payload`, `path` and `body`,
  with JSON as values), so a signal's `when` condition can read a field like `payload.moisture`.

## 0.1.2

### Patch Changes

- [`fe0ac6f`](https://github.com/sedge-hq/sedge/commit/fe0ac6f360c70f4673c7016f674cbe46033d643a) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The `command` signal reports lines a command prints together as one event, whatever way the
  system splits its output: it waits for a quarter-second pause, or 200 lines, before reporting.

## 0.1.1

### Patch Changes

- Updated dependencies [[`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1)]:
  - @sedge-hq/kit@0.3.2

## 0.1.0

### Minor Changes

- [`cab6c2d`](https://github.com/sedge-hq/sedge/commit/cab6c2d47ec5869af4310ce2822d6c28d6fc8c3b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package of signals for what happens on your machine: `webhook` (HTTP POSTs to a local
  address, with a token), `files` (files created, changed or removed in a folder) and `command`
  (what a long-running shell command prints, or a change in what one prints on a schedule).
