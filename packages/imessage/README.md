# @sedge-hq/imessage

iMessage for [sedge](https://sedge.sh), on a Mac: message yourself to talk to your agent, and let
the people you choose talk to it too.

In `sedge`, say "set up imessage", or `sedge install imessage`. It runs on the Mac sedge runs on,
signed in to iMessage in Messages, and needs two permissions once:

- **Full Disk Access** for sedge (System Settings → Privacy & Security → Full Disk Access), so it
  can read `~/Library/Messages/chat.db`. It only reads it. Until it can, the channel's status
  says so and it tries again every 30 seconds.
- **Automation of Messages**, which macOS asks for the first time sedge sends.

Settings:

- `handle`: your own phone number (with its country code) or Apple ID email, the one you message
  yourself at. Your chat with yourself is your chat with sedge.
- `allow`: phone numbers or emails that may talk to sedge. Each gets a conversation of their own,
  and sedge answers them from your iMessage. Pairing with an invite (they send `pair <code>`)
  adds people too.
- `everyone`: let anyone who writes to you talk to sedge, untrusted: what they say can't run risky
  tools without your approval.
- `watch`: chats sedge only watches (numbers, emails, group names, or `*`). Their messages wake
  sedge with your instruction, and nobody there is answered.
- `signature`: put before every message sedge sends someone else (`🤖 ` by default).

Approvals and other choices are a numbered list: reply with the number. Photos and files you send
are saved for the agent; sedge sends files back. Messages sent by a script are plain text, so
sedge's Markdown is shown without its marks. Typing indicators can't be scripted, so there are
none. See
[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md).

MIT
