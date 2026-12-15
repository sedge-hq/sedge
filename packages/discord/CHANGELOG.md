# @sedge-hq/discord

## 0.2.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Watch new messages in one Discord channel separately from paired conversations.

### Patch Changes

- [#123](https://github.com/sedge-hq/sedge/pull/123) [`834bafa`](https://github.com/sedge-hq/sedge/commit/834bafa68ce9499d3ba828d302984313b4ef4cf3) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Paste a Slack or Discord link to follow a conversation. Catch up on replies in one Slack thread after a restart. Compare up to 32 readings with different formats and thresholds on one meter. Inbox shows what changed first, even in a narrow window.

- [#122](https://github.com/sedge-hq/sedge/pull/122) [`3838673`](https://github.com/sedge-hq/sedge/commit/383867309ffdbad429fd9d756918a72e9c96896c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose live updates for a Discord channel, watch a named Bonjour device or track several readings on one meter. Inbox shows which event triggered a fixed alert while messages and notifications keep the words you chose.
- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.1.0

### Minor Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official channel: `@sedge-hq/discord`. DM a Discord bot of your own and sedge answers there:
  say "set up discord" (or `sedge install discord`), give it the bot token, and send the bot
  `pair <code>` with the code sedge shows you. It connects to Discord's Gateway, so nothing has to be
  reachable from the internet. Only DMs from your paired account reach sedge; messages in servers and
  from anyone else get no answer. It shows typing while sedge works, splits long answers, turns
  choices into buttons, sends and receives files, and passes on the message you replied to. The
  desktop app offers it under New channel.

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0
