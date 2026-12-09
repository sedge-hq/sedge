# @sedge-hq/discord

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
