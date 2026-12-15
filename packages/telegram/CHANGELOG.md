# @sedge-hq/telegram

## 0.5.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Watch text and captions in a Telegram group or channel, with a phrase filter and optional edits. Share a single bot connection across these signals and a private chat.

### Patch Changes

- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.4.0

### Minor Changes

- [#51](https://github.com/sedge-hq/sedge/pull/51) [`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Reply to a message on Telegram, or in its thread on Slack, and sedge gets that message with yours,
  so "what was this about?" says what "this" is: the whole message as it was sent, which agent sent
  it, its files, and on Telegram the part you selected. A reply to a message written by a run woken by
  outside content (an email, say) keeps that run's stricter approval rules.
  
  If you use Telegram or Slack, install the new version of its package too: `sedge install telegram`
  or `sedge install slack`. Channels made with the kit can do the same: return the ids of the messages
  `deliver` sent, and pass `repliedTo` with a message.

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.3.0

### Minor Changes

- [`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Photos, documents, voice notes, audio and video you send are saved for the agent, with the caption
  as the message; the agent can look at photos.

### Patch Changes

- Updated dependencies [[`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad), [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9)]:
  - @sedge-hq/kit@0.4.0

## 0.2.3

### Patch Changes

- [`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated READMEs: each package's settings, the details its events carry for sedge's `when`
  conditions, and in the kit, optional secrets and putting a happening's data in `details`.
- Updated dependencies [[`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4)]:
  - @sedge-hq/kit@0.3.3

## 0.2.2

### Patch Changes

- Updated dependencies [[`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1)]:
  - @sedge-hq/kit@0.3.2

## 0.2.1

### Patch Changes

- Updated dependencies [[`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772)]:
  - @sedge-hq/kit@0.3.1

## 0.2.0

### Minor Changes

- [`710b528`](https://github.com/sedge-hq/sedge/commit/710b528aaa90b6de0c39797b3964a7d02eb6c35c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `@sedge-hq/kit` is plain TypeScript now: a signal is `every` plus an `async check` (or an async generator for sources that push), a channel is an `async connect` returning plain functions, and secrets arrive as strings. Effect still runs everything underneath (settings decoding, retries, clean stops), and failures now retry with exponential, jittered backoff from 2 seconds to 5 minutes, saying when in the status line. The Effect API moves to `@sedge-hq/kit/effect`. Telegram is rewritten on the plain API, as the example to copy.

### Patch Changes

- Updated dependencies [[`710b528`](https://github.com/sedge-hq/sedge/commit/710b528aaa90b6de0c39797b3964a7d02eb6c35c)]:
  - @sedge-hq/kit@0.3.0

## 0.1.2

### Patch Changes

- [`7911183`](https://github.com/sedge-hq/sedge/commit/79111832712f12ecc90e6b76da4797eb749f7722) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals import everything from `@sedge-hq/kit`: it hands you Effect's `Effect`, `Stream`, `Schedule`, `Schema`, `Option`, `Redacted` and `Duration`, plus `field.*` settings, `poll(every, check)` and `fetchJson`, so a package needs no `effect` dependency of its own. Community packages: anything tagged `sedge-kit` on npm shows up when you ask sedge to look (`find_packages`), and installing one says plainly that sedge didn't review it. The docs explain how to publish your own.
- Updated dependencies [[`7911183`](https://github.com/sedge-hq/sedge/commit/79111832712f12ecc90e6b76da4797eb749f7722)]:
  - @sedge-hq/kit@0.2.0

## 0.1.1

### Patch Changes

- [`1e6f7ca`](https://github.com/sedge-hq/sedge/commit/1e6f7ca8cf86ca52efb50a7c16d497cc19b4a5c7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The npm pages show the logo, the diagram and working links, point at sedge.sh, and the kit and Telegram packages have READMEs of their own.
- Updated dependencies [[`1e6f7ca`](https://github.com/sedge-hq/sedge/commit/1e6f7ca8cf86ca52efb50a7c16d497cc19b4a5c7)]:
  - @sedge-hq/kit@0.1.1

## 0.1.0

### Minor Changes

- [`101562a`](https://github.com/sedge-hq/sedge/commit/101562a30377f2f53d2dde2cd8f1c2851be417fd) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals. A channel is how sedge and you talk (Telegram first); a signal wakes it when something happens elsewhere, with your instruction for what to do then. Ask in the TUI ("set up telegram", "tell me when my CI fails"): sedge installs the package, asks for secrets in a hidden field and keeps them in your OS keychain, and pairs your account with a one-time invite link. Channels show "typing…" while sedge works, and its messages can carry buttons and files. Write your own with `defineSignal` and `defineChannel` from `@sedge-hq/kit`.
  
  The daemon's agent now runs on pi-durable: every conversation lives in SQLite, a run cut short by a crash or restart resumes where it stopped, and an event that arrives twice is answered once. Under it all are the always-on pieces: an inbox that answers queued events together, timers the agent sets itself, memory files, an outbox with retries, and approvals for risky tool calls that you answer from your phone.

### Patch Changes

- Updated dependencies [[`101562a`](https://github.com/sedge-hq/sedge/commit/101562a30377f2f53d2dde2cd8f1c2851be417fd)]:
  - @sedge-hq/kit@0.1.0
