# @sedge-hq/discord

Discord for [sedge](https://sedge.sh): DM your agent's bot, and it answers there, with buttons for
its questions and approvals.

It connects to Discord's Gateway, so nothing has to be reachable from the internet. Make a bot of
your own in the [Discord Developer Portal](https://discord.com/developers/applications):

1. **New Application**, named as you like.
2. **Bot**: Reset Token, and copy the token. No privileged intents are needed: DMs carry their
   text without Message Content.
3. **Installation**: Discord lets you DM a bot you share a server with. Under Guild Install add
   the `bot` scope, open the install link and add the bot to a server you're in (a private one of
   your own will do); it needs no permissions there. Or tick **User Install** and add it to your
   account; if its profile then offers no way to message it, use a server.

Then in `sedge`, say "set up discord": it asks for the token in a hidden field, keeps it in your
keychain, and shows you a code. Send the bot `pair <code>` in a DM (the invite links its profile):
that pairs your account, and nobody else gets answers. Messages in servers never reach sedge.

Or by hand: `sedge install discord`. Settings: `token` (secret), and `api` for a proxy in front
of Discord's API.

It shows "typing…" while sedge works, keeps its Markdown (Discord renders most of it), splits long
answers, turns choices into buttons and sends files as attachments. Photos, documents and voice
messages you send are saved for the agent. Reply to a message and the agent gets that message with
yours.

## Follow a server channel

`discord-channel` watches a text channel or thread separately from your private chat. Choose
**View Channel** and **Read Message History** for your bot. Turn on **Message Content Intent**
for the text of server messages. Paste a channel or message link into `channel` to watch
the server channel or thread it points to. A numeric channel ID also works. Put the bot token
in the secret field.
Other bots are skipped unless you select **Bots**. Channel members cannot pair by posting there.

Set `events` to `Bot mentions` for direct mentions of your bot. To match one of several
phrases, choose `Keywords` or `Mentions or keywords` and supply `keywords` as a list
of strings. Matching ignores case. Each event includes `mentioned` and, when present,
the matching `keyword`.

Set `live: true` to share a Gateway connection across the bot’s server watches. Discord
can send events for all server channels the bot can see. sedge checks the ID, then reads
the history of the chosen channel. It also checks after reconnecting and once a minute
while online. With live updates off or the socket unavailable it checks every 15 seconds.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md).

MIT
