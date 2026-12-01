---
title: Desktop app
description: An experimental desktop app for macOS, Linux and Windows on the same sedge as the command line, attached to each GitHub release.
---

The desktop app is **experimental**. Each [GitHub release](https://github.com/sedge-hq/sedge/releases)
carries a build for macOS (a universal `.dmg`), Linux (a `.tar.gz`; no AppImage yet) and Windows
(a `.zip`), named `sedge-desktop-<version>-<os>-<arch>`. Expect rough edges, and keep the
[command line](./getting-started.md) for anything that matters.

## One sedge

The app is a window on the sedge you already have. It uses `~/.sedge` (its config, memory, agents,
channels and signals), the same daemon, and pi's own logins and chat sessions, so a chat started in
the app shows up in `sedge` in the terminal and the other way round. When no daemon is running, the
app starts the `sedge` it ships with; when one is, from the terminal or at login, it uses that one.
Quitting the app leaves sedge running unless you turn that off in Settings.

## What works

- Chatting with sedge, with streaming, tool calls, slash commands, `@` file mentions, queued and
  steered messages, images and PDFs, and per-chat drafts.
- Projects: a folder per project, its chats, its own skills and prompts, a file and changes panel,
  and rewinding a chat (and its files) to before a message.
- sedge's own conversations: each agent's, a signal's, a subagent's; posting into them with files.
- Approving or denying a held tool call: Activity's Approvals (the sidebar counts them), the
  conversation that asked, or the menu bar. While the app is running (its window open or only
  in the menu bar), a background run asks there even with no
  [channel](./channels-and-signals.md) connected; with neither, a risky call is refused.
- Activity, memory, channels and signals, MCP servers, extensions, accounts, model providers and
  settings, each on its own page; starting sedge at login (macOS and Linux).
- Notifications from the app while it runs (approvals, messages, finished work, goals, problems),
  in place of sedge's own; pressing one opens what it's about, and the Dock counts the held
  approvals. Settings › Notifications says which pop up and where.
- Settings › Accounts: your model providers (signing in and out), and the services your
  features sign in to (Google, Microsoft, GitHub, Slack, or any OAuth 2.0 service with Custom…).

## Not yet

- Installing channels, signals and extensions from the app: use `sedge install` and `sedge pi install`.
- An agent's own notification settings: set them in the settings file (`agents.<name>.notifications`).
- Windows: no start at login, and the file panel and file snapshots need Git on the `PATH`.
- Choosing a project folder with a dialog works on macOS only; elsewhere, drop the folder on the
  sidebar.

## macOS

The `.dmg` is signed with sedge's Developer ID and notarized, like the `sedge` binary inside it.
Builds made without the signing keys are signed ad hoc: open them with right-click › Open the first
time.
