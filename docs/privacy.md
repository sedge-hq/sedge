---
title: Privacy
description: What sedge stores, what your model and connected services can see, and how to remove access and local data.
---

# Privacy

sedge runs on your computer. You choose a model, the services to connect and which tasks can run
while you’re away. sedge sends no usage telemetry. A chat or a background task can still share
information with the services you choose.

## What you share

- **Models.** A cloud provider can receive your messages, attachments, relevant memory, instructions
  and tool results, including content from a connected account. Background tasks can send this
  information while you’re away. Check the models used for chat, agents, filters and approvals.
  A [local model](./models.md) runs on your computer. Tools and connections can still use the network.
- **Accounts.** Sign-in goes from your computer to the provider. The provider can share an account
  identifier such as your email address or GitHub login, granted permissions and sign-in tokens.
  sedge uses them to identify the account and keep your chosen connections working. No sedge
  sign-in server handles that exchange.
- **Connections.** A signal can bring information such as a new message, a calendar event or a
  private pull request into your inbox. A workflow, tool or channel can send results to the people
  and services you select. Review destinations before letting work run unattended.
- **Extensions and apps.** Installed code can access files and network services. An app can load
  content from the web. If you request a model-generated guide, sedge sends the extension name,
  operating system, selected package notes and available actions to the displayed model. You can
  use the local guide or skip setup.
- **Discovery and updates.** Searching for packages or models, checking for updates and downloading
  files contact the relevant registries or hosts. They can see your network address and the
  request, including any search terms.

## Google and Gmail

When you connect Google, sedge uses the account email address to identify your sign-in.
The Mail package uses IMAP and SMTP. Google’s [mail permission](https://developers.google.com/workspace/gmail/api/auth/scopes)
allows reading, sending and permanently deleting email. Check the permission screen before
continuing. You can cancel sign-in.

The mailbox signal reads new mail in the folder you choose. It can pass sender details,
subjects and message text to your agent, and keep attachments if you enable them. Its actions
can send, reply to, move and mark messages. The email channel uses pairing to exchange messages
and files with you. The [Calendar signal](./channels-and-signals.md#calendars) uses a separate
calendar link.

These features can put mail in local records and share it with your configured model, tools,
workflows or message recipients. Check their privacy and retention terms before connecting.
If those services should never see your mail, leave the mailbox disconnected.

## What stays on this computer

sedge stores settings, conversations, memory, inbox items, run history and files in its
[data directory](./configuration.md), normally `~/.sedge`. Some records can include message
content or tool output. [Logs](./logs-and-runs.md) rotate, but other records can remain until
you remove them. The desktop app keeps its own settings and drafts. pi also has a separate
folder for model logins and sessions.

sedge stores service account credentials in your operating system’s keychain when available.
On systems without a keychain, or if you select file storage, it uses `secrets.json` in the data
directory. Keep the directory and any backups private. Enter secrets in the dedicated fields,
and keep them out of chats and screenshots.

## Stop access and remove data

1. Disconnect the channels and signals that use the account. Open **Connectors › Accounts**
   and choose **Sign out**, or ask sedge to sign out with `sign_out`. This removes the saved
   account and its tokens. Pausing a connection keeps its settings.
2. Revoke the app in the provider’s account settings. For Google, open
   [third-party connections](https://myaccount.google.com/connections). For a calendar link,
   reset or disable the link at its source.
3. Signing out leaves existing conversations and records in place. To clear the local
   sedge data directory, follow [Uninstall](./getting-started.md#uninstall) and review what will
   be removed. See [desktop removal](./desktop.md#uninstall) for the separate settings folder.
   Check pi’s folder, project files and backups separately.
4. Removing local data leaves any copies already sent to providers or recipients with them.
   Use those services’ controls to manage those copies.

For questions about data handling, contact the maintainers through the
[sedge project](https://github.com/sedge-hq/sedge). Keep personal information, tokens, logs
and message contents out of public reports.
