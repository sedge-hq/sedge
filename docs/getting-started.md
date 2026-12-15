---
title: Getting started
description: Install sedge, log in to a model, and reach it from your phone.
---

## Install

Download sedge for [Mac](https://sedge.sh/download/macos), [Windows](https://sedge.sh/download/windows)
or [Linux](https://sedge.sh/download/linux). Follow the [install guide](./desktop.md#install)
for your computer, then open sedge. The desktop app includes its runtime. You can get started
without installing Node.js, npm or Bun.

## Your first chat

1. **Choose a model.** Sign in to a provider you use, add a server or choose later. If a
   downloadable model fits your computer, sedge shows a local option with the estimated size
   and speed. You can always explore local models in [Models](./models.md).
2. **Decide when sedge should ask.** Set separate preferences for new chats and background work.
   Start with **Ask first** if you want to review changes. **Run freely** allows changes,
   including installs and removals, without a prompt. You can change either choice in Settings.
3. **Pick a first message or start with a blank chat.** Edit the message, then send it.
   If you skipped model setup, choose a model in the message box when you’re ready.

![A new chat in sedge, ready to choose a task](./screenshots/desktop-new-chat.png)

For example, try “Help me plan tomorrow. I have a 10 am appointment and need an hour to shop.”
For something you can come back to, pick **Build a habit tracker**. Your saved app appears
under [Apps](./apps.md). You can ask for changes right beside it.

To add a tool, open **Connectors › Extensions**. After you install an extension you trust,
you can get a [setup guide](./mcp-and-skills.md#finish-setup) or skip it and return later.

## In the terminal

Use the install script

```sh
curl -fsSL sedge.sh | sh
```

Or install with npm.

```sh
npm i -g @sedge-hq/sedge
```

Both give you one `sedge` command. It updates itself (see [Configuration](./configuration.md) to
turn that off).

The script also sets up tab completion: it writes completion scripts for zsh, bash and fish, and
asks before adding sedge to your PATH and completion to `~/.zshrc` or `~/.bashrc`. Say no, or run it
without a terminal, and it prints the lines to add instead. Installed with npm, see
[Tab completion](./commands.md#tab-completion).

### First run

```sh
sedge
```

This opens a chat in your terminal and starts the background service. If you see **Choose a model
to start**, press **Enter** in the empty message box to begin setup. You can also type
`/sedge setup` at any time.

1. **Choose a model.** Sign in with an account, enter an API key privately or select a connected
   model. If sedge finds a suitable local option, you can download it here. Open `/local-models`
   any time for all local options. Press **Enter** to finish setup once the model is ready.
2. **Set approvals.** Use **↑** and **↓** to move between new chats and background work, and **←**
   and **→** to pick a mode. New chats run freely by default, including installs. Background work
   asks first. Choose **Continue** to save these defaults for the desktop app and terminal.
3. **Start a chat.** Pick an idea to edit or leave the message blank. Read the draft and press
   **Enter** when you want to send it. Your first message is never sent just by picking an idea.

![Choose how often sedge asks before acting in new chats and background work](./screenshots/tui-setup.svg)

Try `/sedge starters` for more ideas. You can search by name or task. Use `/login` to add another
provider and `/permissions ask` to review changes. See [Models](./models.md) and
[Background work](./security.md#ask-auto-or-yolo). The standalone installer includes `fd` and `rg`,
so the terminal can search files without waiting for a download on first launch.

Ask it anything. For one answer without the TUI:

```sh
sedge -p "summarize the changes on this branch"
```

## Talk to it from your phone

In a desktop or terminal chat, say “Set up Telegram.”

1. Sedge installs the Telegram package, asking first in Ask first or Auto mode.
2. Create a bot by sending `/newbot` to [@BotFather](https://t.me/BotFather).
   Enter the bot token in sedge’s hidden field so it goes straight to your OS keychain.
3. Open the invite link on your phone to pair your Telegram account. It works once and
   expires in 30 minutes. Only paired accounts get answers from your bot.

Now write to your bot. sedge answers there and shows "typing…" while it works. When
[background work needs your approval](./security.md), you can approve or deny it there.

## Keep it running

The daemon runs until you stop it or log out. To start it at login:

```sh
sedge start --service
```

On Linux, starting at login requires a running systemd user session. Without one, start sedge
with `sedge start` or open the desktop app. Trying to enable login startup leaves an existing
daemon running if the service is unavailable.

`sedge stop` stops it and removes the login service.

## Uninstall

```sh
sedge uninstall
```

It lists what it will remove and asks first. It stops the daemon and the login service, deletes
the secrets it kept in your keychain, and deletes `~/.sedge`: memory, conversations, settings,
logs, packages, and the binary if you installed with `curl`. `--keep-data` keeps your memory,
conversations, settings and packages for a later reinstall (the binary still goes). `--yes` skips
the question, for scripts.

pi's folder (`~/.pi/agent`, with your model logins, MCP servers and skills) stays. If you
installed with npm, finish with `npm rm -g @sedge-hq/sedge`.

## Look things up

sedge carries its docs. `sedge manual <words>` finds the parts that answer them (`sedge manual
stop a noisy signal`), and `man sedge` shows the commands and settings. The agent reads the same
docs with its `manual` tool, so you can also just ask it.

## Next

- Get woken when something happens: [Channels and signals](./channels-and-signals.md).
- See what it keeps between conversations: [Memory](./memory.md).
