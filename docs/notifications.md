---
title: Notifications
description: What sedge tells you about, where it shows up (the TUI, the desktop app, your OS), and the settings that change it.
---

sedge works while you're away, so it tells you when something needs you or is worth knowing. It
doesn't tell you about every event: a signal that fires and is handled quietly stays in the
[inbox](./logs-and-runs.md). These are what make a notice:

| Notice   | When                                                                                                                                               | Pops up                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| message  | An agent sent you a message (`send_message`, a signal's `reaction`).                                                                               | Only when no channel delivered it          |
| approval | A tool call is held for your answer (see [Security](./security.md#the-permission-policy)).                                                         | Yes                                        |
| finished | A task you handed over from the terminal (`/sedge run`, `/sedge tell`), or a timer, finished or failed.                                            | Yes                                        |
| goal     | A [goal](./agents.md#goals) was met, or is blocked until you do something.                                                                         | Yes                                        |
| problem  | A channel or signal ended, couldn't start or keeps failing; an [account](./accounts.md) needs signing in again; the [budget](./limits.md) ran out. | Yes, the same problem at most once an hour |

A message your phone already got (Telegram delivered it) is still a notice, but doesn't pop up
again on your computer. One that couldn't be delivered (the channel is down) does.

## Where they show up

- **The TUI** shows each notice in the chat as it comes, and the ones from while it was
  reconnecting. Finished work reads as before ("Background task finished: …"), and the TUI's agent
  reads it on its next turn; the rest are notes for you that the agent doesn't read. An approval
  says how to answer it: `/sedge approve <id>` or `/sedge deny <id>`.
- **The desktop app**, while it's open, shows them and pops them up itself.
- **Your OS**: while no desktop app is open, the daemon pops them up itself. On macOS they come
  from Sedge: from a small helper app beside the `sedge` command, or from the desktop app when the
  daemon is the app's own. macOS asks once whether Sedge may. Until you answer, and where there's
  no helper, they come through `osascript`, with Script Editor's icon. macOS never asks twice: if
  you missed the question, turn Sedge on in System Settings › Notifications. On Linux,
  `notify-send` when it's installed; on Windows, a toast through PowerShell. It never waits for
  one, and a notifier that fails is logged once in `daemon.log`.
- **Your terminal**: for a notice nothing else pops up (no desktop app, and the daemon isn't
  showing OS notifications, or can't), the TUI sends a terminal notification: OSC 9, which iTerm2,
  Ghostty, WezTerm and Kitty show, or OSC 777 in foot, urxvt and VTE terminals. Inside tmux it needs
  `set -g allow-passthrough on`. This is the one that reaches you over SSH.

Each notice pops up in one place only: the desktop app takes over from the daemon while it's open,
and the terminal notification is for when neither pops it up.

## Settings

`notifications` in [config.json](./configuration.md#notifications), read again whenever it changes:

```json
{
    "notifications": {
        "system": "auto",
        "kinds": { "finished": false },
        "terminal": true
    }
}
```

| Setting                  | What it does                                                                                          | Default |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | ------- |
| `notifications.enabled`  | `false` turns every pop-up and terminal notification off. The TUI still shows notices in the chat.    | `true`  |
| `notifications.system`   | The daemon's OS notifications: `auto` while no desktop app is open, `always` (even then), or `never`. | `auto`  |
| `notifications.kinds`    | Each kind on or off: `message`, `approval`, `finished`, `goal`, `problem`.                            | all on  |
| `notifications.terminal` | The TUI's terminal notifications, for what nothing else pops up.                                      | `true`  |

To get terminal notifications instead of OS ones (say, in a terminal you live in), set
`"system": "never"`. Apps can change these settings through the daemon too.

### Per agent

An [agent](./agents.md) can have its own `notifications` (`enabled`, `system`, `kinds`; not
`terminal`), which override the global ones key by key for the notices from its conversations,
its subagents' and its signals' own included. This mutes everything from `ci` but problems and
approvals:

```json
{
    "agents": {
        "ci": {
            "purpose": "Watch the CI signal; tell me only when main breaks.",
            "notifications": { "kinds": { "message": false, "finished": false } }
        }
    }
}
```

A kind left out of an agent's `kinds` follows the global setting. Muting only stops pop-ups (OS and
terminal): the notices still reach the TUI's chat and the desktop app, which lists a held tool call
even when its approvals are muted.

## For apps

An app hears notices through the daemon's `WatchNotices` request, saying what it is (`tui`,
`desktop` or `other`). The stream starts with the notices from the last 10 minutes, or those after
the `since` it gives (the `createdAt` of the last one it saw), so a reconnect misses none. Each
notice says whether it's worth a pop-up by your settings (`alert`) and who shows it (`popup`:
`system` when the daemon did, `app` when it's left to the desktop app, `none`). While a `desktop`
stream is open, the daemon leaves pop-ups to it.
