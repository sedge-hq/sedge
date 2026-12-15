---
title: Privacy
description: What sedge stores, what your model and connected services can see, and how to remove access and local data.
---

sedge runs on your computer. You choose a model, the services to connect and which tasks can run
while you’re away. sedge sends no usage telemetry. A chat or a background task can still share
information with the services you choose.

## What you share

- **Models.** A cloud provider can receive your messages, attachments, relevant memory, instructions
  and tool results, including content from a connected account. Background tasks can send this
  information while you’re away. Check the models used for chat, agents, filters and approvals.
  A [local model](./models.md) runs on your computer. Tools and connections can still use the network.
- **Accounts.** The provider can share an account identifier, such as your email address or GitHub
  login, granted permissions and tokens. sedge uses these to identify your account and keep the
  connections you choose working. Microsoft, GitHub and accounts using your own app registration
  connect directly to their provider. [Shared Google sign-in](#google-and-gmail) uses an optional
  service operated by sedge. You choose the method before signing in.
- **Connections.** A signal can bring information such as a new message, a calendar event or a
  private pull request into your inbox. A workflow, tool or channel can send results to the people
  and services you select. Review destinations before letting work run unattended.
- **Extensions and apps.** Installed code can access files and network services. An app can load
  content from the web. If you request a model-generated guide, sedge sends the extension name,
  operating system, selected package notes and available actions to the displayed model. You can
  use the local guide or skip setup.
- **Room and device alerts.** A watched conversation can bring other people’s messages
  into your inbox or a model request. Only connect sources you have permission to share.
  For fixed alerts, the local Inbox can show up to 200 characters of the event alongside
  your message. The preview stays out of the notification and the message sent to a channel.
  Live Discord watches receive server events for the bot and check the chosen channel.
  A Bonjour watch sends the exact device name on your local network.
  The optional app and drive alerts may include an app name or mount path. FTP uploads
  and incoming device email use unencrypted connections on your local network.
  Home Assistant checks one entity and ignores extra attributes. Its access token
  has the permissions of its account, which may cover other devices.
- **Public updates.** Bluesky receives the public profile you choose. The npm registry
  sees the public package name and tag you follow. A website you follow can see
  requests for its page and feed. Only the direct feed link is used with an account.
- **Weather.** When you set up a forecast, [MET Norway](https://api.met.no/doc/TermsOfService)
  receives the coordinates you entered rounded to two decimals and your IP address.
  Use a nearby town centre if you prefer. sedge checks your alert limits locally.
- **Discovery and updates.** Searching the official connector list happens on your
  computer. Community searches, model searches, update checks and downloads
  contact the relevant registries or hosts. They can see your network address and the
  request, including any search terms.

## Google and Gmail

When you connect Google, sedge uses your email address to identify the account.

- **Shared sign-in.** Only invited testers can use [auth.sedge.sh/google](https://auth.sedge.sh/google).
  Your browser returns to sedge on your device. To complete sign-in, your device sends the code and
  its proof key to sedge’s service on Cloudflare, which exchanges them with Google. At renewal it
  sends the refresh token. The service can see your email address and tokens, checks that you’re
  invited and returns the result to your device. It has no token storage or Worker request logs.
  Cloudflare processes network details such as your IP address to deliver and rate-limit requests.
  The invitation-only identity test cannot read mail.
- **Gmail review.** A separate Google registration lets a designated reviewer demonstrate Mail.
  The same service sees full Gmail tokens during sign-in and automatic renewal. These tokens can
  read, send and permanently delete messages across the account. Choosing one folder in sedge
  limits what the signal watches. Google still grants account-wide access. The service checks the
  reviewer's identity and returns the tokens without storing them. The computer connects to Gmail
  directly.
- **Your own registration.** Sign-in and renewal go directly to Google. Use this option for Gmail.
  sedge stores your registration details and tokens on this computer. Only the client secret and
  tokens need the secret store. Keep these details private.

### Mail access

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
If those services should never see your mail, leave the mailbox disconnected. sedge uses Google
data to provide the features you request. The sign-in service does not sell data, serve ads or train
models. sedge’s use and transfer of information received from Google APIs is subject to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including its Limited Use requirements. Only connect a model or service that respects those limits.

The sign-in service retains no Google account data after the request. Local mail data, including
quoted messages, remains until you remove the relevant conversations, records or data directory.
Disconnecting stops new deliveries. See [Stop access and remove data](#stop-access-and-remove-data).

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

For privacy questions, email [hello@thebinary.dev](mailto:hello@thebinary.dev). Keep personal
information, tokens, logs and message contents out of public reports.
