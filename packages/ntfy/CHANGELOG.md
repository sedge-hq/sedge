# @sedge-hq/ntfy

## 0.1.0

### Minor Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official channel, `@sedge-hq/ntfy` (`sedge install ntfy`): what sedge tells you arrives as a push notification on your phone through ntfy, on ntfy.sh or a server of your own, with no account. Publish to the topic to write to sedge; up to three choices are buttons (approve or deny from the notification), more are a numbered list you answer by number; files go both ways as attachments. It pairs when you publish `pair <code>` to the topic, resumes where it left off after a restart or a dropped connection, and refuses a topic short enough to guess unless a token protects it, since on ntfy.sh the topic's name is the lock. The desktop app offers it under New channel.

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0
