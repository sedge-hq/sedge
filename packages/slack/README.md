# @sedge-hq/slack

Slack for [sedge](https://sedge.sh): message your agent in a DM, and it answers there, with buttons
for its questions and approvals.

It uses Socket Mode, so nothing has to be reachable from the internet. Make an app at
[api.slack.com/apps](https://api.slack.com/apps):

1. **Socket Mode**: turn it on; create the app-level token it offers (`xapp-…`, with
   `connections:write`).
2. **Event Subscriptions**: subscribe to the bot event `message.im`.
3. **Interactivity & Shortcuts**: turn it on (needed for buttons).
4. **App Home**: allow users to send messages from the Messages tab.
5. **OAuth & Permissions**: add the bot scopes `chat:write`, `im:history`, `files:write` and `files:read` (for files you send it);
   install the app, and copy the bot token (`xoxb-…`).

Then in `sedge`, say "set up slack": it asks for both tokens in hidden fields, keeps them in your
keychain, and shows you a code. Send the bot `pair <code>` in a DM: that pairs your account, and
nobody else gets answers.

Files you send the bot (with `files:read`) are saved for the agent. It can also post in channels
the bot is in: the agent's `act` tool has a **`post`** action, behind your permissions.

## As you, with an account

Instead of the bot token, `account` can name a Slack account you signed in to with sedge
(`sign_in`). **Then sedge reads and posts as you, not as a bot.** Slack lets an app that signs in
on a computer ask only for user scopes, so the token is yours:

- you talk to sedge in your DM with yourself (send `pair <code>` there), and its answers show
  under your name;
- it reads only that DM, and only what you write there; your other DMs are left alone;
- its `post` action posts as you, in channels you're in.

Socket Mode still needs the app-level token (`appToken`). For the sign-in, under **OAuth &
Permissions** add the redirect URL `http://localhost:53682/`, turn on PKCE, and add the **user**
token scopes `chat:write`, `im:history`, `files:read` and `files:write`; under **Event
Subscriptions**, subscribe to `message.im` on behalf of users. Give sedge the client ID and no
secret ([Accounts](https://github.com/sedge-hq/sedge/blob/main/docs/accounts.md#slack)). Give
`botToken` or `account`, not both.

## Watch a channel

Choose `slack-channel` and paste a channel link or ID in `channel` for new top-level posts.
For replies to one message, paste the Slack message link instead. Add your bot to that channel
and use a bot token with `channels:history` or `groups:history`. It checks one page of
history a minute, skips posts on the initial read and catches up after a restart.
Set `includeReplies` to `true` to watch replies to the 15 most recent posts too. Sedge
checks only changed threads, a minute apart. Older posts fall out of this window as new
ones arrive. A message link always watches just its thread. Choose `bots` to include other bots’ posts.

To follow mentions of your bot, choose **App mentions** under `slack-activity`. Subscribe to
[`app_mention`](https://docs.slack.dev/reference/events/app_mention/) with `app_mentions:read`.
The watch follows the selected channel and counts a post once if Slack sends both events.

Use `slack-activity` with Socket Mode to receive messages, thread replies, edits, deletions,
pins, reactions, membership and channel changes live. The optional `command` setting also accepts a registered slash command by exact name in this channel. Its arguments can reach your model. Leave the setting blank to ignore commands. Enable the matching bot event subscriptions
in Slack and select your events in sedge. Use the same app-level token as your sedge Slack
chat to share one socket. Delivery can be split if a second program uses the same app token.
A watcher is separate from direct messages and never accepts pairing from a channel.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
