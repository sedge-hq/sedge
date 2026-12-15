# @sedge-hq/telegram

Telegram for [sedge](https://sedge.sh): message your agent from anywhere, and it answers there.

In `sedge`, say "set up telegram". It installs this package, asks for your bot token in a hidden
field (create a bot with [@BotFather](https://t.me/BotFather)), keeps it in your keychain, and
gives you a one-time link that pairs your Telegram account. Nobody else gets answers.

Or by hand: `sedge install telegram`. Settings: `token` (secret), and `api` for a Bot API server
of your own.

It shows "typing…" while sedge works, renders its Markdown, turns choices into buttons (approve
or deny a risky command from your phone) and sends files. Photos, documents and voice notes you
send are saved for the agent, which can look at a photo (a receipt, a screenshot). Reply to a
message and the agent gets that message with yours. See
[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md).

To watch a group or channel, add the bot there and choose `telegram-posts`. Use its public
name, a public message link or a negative chat ID for `group`. The optional `contains` phrase
narrows new text and captions. Turn on `edits` to include changes. Telegram group privacy
settings apply. This signal cannot answer approvals or pair anyone.

The same bot can receive private messages and group updates on one sedge computer. Another
app using the token at the same time can interrupt delivery. Give it its own bot.

MIT
