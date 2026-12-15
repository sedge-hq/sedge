# @sedge-hq/ntfy

## 0.1.1

### Patch Changes

- [#135](https://github.com/sedge-hq/sedge/pull/135) [`cbb8654`](https://github.com/sedge-hq/sedge/commit/cbb8654986b8bc8b4b1cf54ea6d37f29a4d8c858) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skip recent messages and button presses when ntfy sends them again after reconnecting. Messages ignored before pairing stay ignored.
- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.1.0

### Minor Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official channel, `@sedge-hq/ntfy` (`sedge install ntfy`): what sedge tells you arrives as a push notification on your phone through ntfy, on ntfy.sh or a server of your own, with no account. Publish to the topic to write to sedge; up to three choices are buttons (approve or deny from the notification), more are a numbered list you answer by number; files go both ways as attachments. It pairs when you publish `pair <code>` to the topic, resumes where it left off after a restart or a dropped connection, and refuses a topic short enough to guess unless a token protects it, since on ntfy.sh the topic's name is the lock. The desktop app offers it under New channel.

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0
