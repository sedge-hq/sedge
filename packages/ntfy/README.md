# @sedge-hq/ntfy

[ntfy](https://ntfy.sh) for [sedge](https://sedge.sh): what sedge tells you arrives as a push
notification on your phone, and what you write back reaches it, with buttons for its questions and
approvals. No account, no bot to make: ntfy.sh is free, or use a server of your own.

1. Install the ntfy app ([Android and iOS](https://docs.ntfy.sh/subscribe/phone/)), or use the
   web app at [ntfy.sh/app](https://ntfy.sh/app).
2. In `sedge`, say "set up ntfy" and give it a topic nobody could guess (it suggests one). It
   shows you a code.
3. In the app, subscribe to that topic and publish `pair <code>` to it: Android has a message bar
   at the bottom of a topic, and so does the web app (open `https://ntfy.sh/<topic>`). That pairs
   the topic.

Settings: `topic`, `server` (default `https://ntfy.sh`), and `token` (secret) for a protected topic.

## The topic is the lock

ntfy has no accounts on its free server and no senders on a message: anyone who knows a topic's
name on ntfy.sh can read everything published to it and publish to it. So:

- **Before pairing**, sedge ignores everything on the topic but the pairing code, which is shown
  only on your screen.
- **After pairing**, every message on the topic is yours, and so is every button press, approvals
  included. Someone who learns the topic's name could read what sedge sends and talk to it as you.

Keep the topic's name secret, like a password: sedge refuses one shorter than 16 characters unless
a token protects it, and suggests a random one. For more, use a
[protected topic](https://docs.ntfy.sh/config/#access-control) on your own server (or a reserved
one on ntfy.sh Pro) and give sedge an access token that can read and write it. Buttons carry that
token, so anyone who can read the topic sees it: give one for this topic only.

## What it does

- **Formatting**: messages are Markdown. ntfy's web app renders it; the phone apps show it as
  written. Long answers are split into parts.
- **Choices**: up to three become buttons; pressing one publishes a quiet message to the topic that
  sedge reads as your pick. More than three are a numbered list: answer with the number.
- **Files**: sedge's files go as attachments, where the server takes them (ntfy.sh: up to 15 MB,
  kept 3 hours); when it doesn't, sedge says which it couldn't send. Files you attach are saved
  for the agent.
- **Reconnecting**: sedge catches up on messages the server still has. It remembers the last 500
  message IDs so a replay of a recent message or button press doesn't count twice.

ntfy.sh limits how much one address may publish in a day; if a busy sedge runs into it, use ntfy
Pro or a server of your own.

What you publish shows on your other devices too: ntfy sends every message on a topic to everyone
subscribed. sedge's own are titled "sedge", which is also how it tells them apart; don't title
yours that.

See [Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md#ntfy).

MIT
