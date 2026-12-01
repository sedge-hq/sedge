# @sedge-hq/web

## 0.2.0

### Minor Changes

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Two new signals. `web-value` reads one value, or several named `fields`, from a page (a CSS
  selector, `@attribute` for an attribute) or a JSON API (a path, with `method`, `body`, `headers`
  and a `token` from the keychain), and reports when it changes, with `value` and `previous`. Text
  that is plainly a number is read as one (`$1,299.00` is 1299), so `when: value < 500` works. After
  `failures` failed looks in a row (default 3) it reports the site `down`, and `up` when it's back.
  `stream` keeps a connection to a server-sent events address or a WebSocket and reports each
  message, with JSON in `data`; it reconnects with backoff, resumes with `Last-Event-ID`, and can
  `send` messages on connecting, for ntfy, Gotify and Home Assistant.

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad), [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9)]:
  - @sedge-hq/kit@0.4.0

## 0.1.2

### Patch Changes

- [`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated READMEs: each package's settings, the details its events carry for sedge's `when`
  conditions, and in the kit, optional secrets and putting a happening's data in `details`.
- Updated dependencies [[`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4)]:
  - @sedge-hq/kit@0.3.3

## 0.1.1

### Patch Changes

- Updated dependencies [[`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1)]:
  - @sedge-hq/kit@0.3.2

## 0.1.0

### Minor Changes

- [`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official packages: `@sedge-hq/slack`, a second channel over Socket Mode (DMs, buttons, files, pairing by code); `@sedge-hq/github`, with `github-ci` for failing Actions runs and `github` for reviews asked of you, assignments and mentions; and `@sedge-hq/web`, with `web-page` for pages whose text changes and `feed` for new posts on RSS and Atom feeds. MCP servers that sign in with OAuth now work in the daemon too, using the sign-in you did in the TUI. A signal's `every` can depend on its settings.

### Patch Changes

- Updated dependencies [[`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772)]:
  - @sedge-hq/kit@0.3.1
