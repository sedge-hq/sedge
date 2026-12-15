# @sedge-hq/mail

Email for [sedge](https://sedge.sh), the always-on agent, over IMAP and SMTP:

- **`email`**, a channel: write to sedge's address, and it answers by email, in the same thread.
- **`mailbox`**, a signal: each new mail wakes sedge with its sender, subject and text, and its
  actions send, reply to, file and mark mail.

In `sedge`, say "set up email" or "tell me when Ada writes, and file newsletters away".

**Logging in.** Sign in with a Google or Microsoft account (Gmail, Google Workspace, Outlook.com,
Microsoft 365) and set `account` to its name: see
[Accounts](https://github.com/sedge-hq/sedge/blob/main/docs/accounts.md). Or give the address and
an app password, for providers that allow one: Gmail, iCloud, Yahoo and Fastmail make you create
it for mail apps, in the account's security settings. Either way, what logs in stays in your
keychain. sedge knows the servers of Gmail, Outlook, iCloud, Fastmail, Yahoo, AOL, Zoho and GMX;
for others, set `imap` and `smtp` as `host:port`. A bridge on your machine (Proton Mail Bridge)
works too.

**The channel.** Give sedge an address of its own, or share yours through an `alias` such as
`you+sedge@gmail.com`, so only mail to the alias reaches it and the rest of your mailbox is left
alone. You pair by emailing the code from the invite. Since anyone can put your address in `From`,
it then only reads mail your mail server found your own domain vouched for (DMARC, or a DKIM
signature of your domain); anything else gets no answer, and the connection's status says why.
Questions come with numbered choices, answered with the number or the word. Auto-replies are
ignored, so an out-of-office can't start a loop.

**The signal.** It watches a folder (`INBOX` by default), only looking: mail stays unread. It
starts with what arrives after you connect it. Set `attachments` to keep them for the agent. Its
details are `from`, `name`, `to`, `cc`, `subject`, `date`, `messageId`, `text` and `attachments`,
for conditions like `when: from = boss@work.com`. Its actions:

| Action  | What it does                                                    |
| ------- | --------------------------------------------------------------- |
| `send`  | Send a mail.                                                    |
| `reply` | Reply to a mail, to its sender or (`all`) everyone on it.       |
| `move`  | Move a mail to `archive`, `trash`, `junk`, or a folder by name. |
| `mark`  | Mark a mail read or unread, flagged or not.                     |

They go through your permissions, like any action. Mail is outside content: anyone can write to
you, so what it says is handed to the agent as data, not instructions.

## Receive alerts from devices

The `smtp` signal accepts mail directly from a printer or scanner. By default it listens on
127.0.0.1 port 2525 for mail to `sedge@local.test`. Change `to` for another recipient.
For a device on a trusted local network, set this computer’s private IPv4 address and list
the allowed sender addresses. Traffic is unencrypted. Messages are limited to 2 MB and
attachments are saved only if requested. It never relays, replies or pairs a sender.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
