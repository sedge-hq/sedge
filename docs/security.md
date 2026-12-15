---
title: Security
description: What sedge does without asking, where your secrets go, and who can talk to it.
---

sedge runs with your rights on your machine. These are the limits it keeps.

## Runs you watch, and runs you don't

- **Watched**: anything you start yourself (a chat in the TUI or the desktop app, `sedge -p`,
  `/sedge run`). Tools run as in any coding agent, without asking, unless you tell the chat to
  [ask first](#chats-that-ask-first).
- **Unwatched**: everything else (a Telegram message, a signal, a timer, a dream). Here the
  permission policy applies.

## Chats that ask first

In setup and **Settings › Permissions**, choose separately for **New chats** and
**Background work**. Select **Ask first**, **Auto** or **Run freely** in each row.
Changing one row leaves the other alone.

- **Ask first** shows you a command, file change or tool call before it runs. You can allow it
  once, allow that kind of call for this chat, or deny it. Reading and searching need no approval.
- **Auto** uses a [judge](#ask-auto-or-yolo) for ordinary tools. You still review setup changes.
- **Run freely** lets the chat use tools and change setup without approval. This includes writing
  files, installing code, creating or removing an app and saving a workflow or dashboard. Only use
  it with tools and content you trust. You still enter missing credentials yourself.

Use the control below the message box or type `/permissions ask`, `/permissions auto` or
`/permissions free`. The choice stays with that chat, including forks and reopened chats. A
chat without a choice follows `permissions.chat`, which defaults to `allow`. Change it with
`/permissions default ask`, for example. If nobody can answer a prompt, as in `sedge -p`, a
call that needs approval is refused.

These settings govern calls the model makes. You can still run a command yourself (`!…`)
or give a task to the daemon with `/sedge run` or `/sedge tell`. Setup changes in that task
follow the background setting.

A command you type can ask for a password (`!sudo …`). What you type while it hides the answer goes to
that command only: sedge doesn't keep it, and it isn't in the output the model reads. The agent's own
commands have no terminal, so they can't ask you for one.

## The permission policy

| Tool                                                                          | Unwatched runs                              | Runs woken by outside content                     |
| ----------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| Reading and searching (`read`, `grep`, `find`, `ls`, `recall`, `tool_search`) | allowed                                     | allowed                                           |
| Writing files (`write`, `edit`)                                               | `permissions.write`, default **allow**      | also `permissions.signals.write`, default **ask** |
| Shell (`bash`)                                                                | `permissions.bash`, default **ask**         | also `permissions.signals.bash`, default **ask**  |
| MCP tools and anything else                                                   | `permissions.mcp`, default **ask**          | also `permissions.signals.mcp`, default **ask**   |
| sedge's own (`send_message`, `tell`, `subagent`, timers)                      | allowed, unless an agent's `tools` deny one | allowed, unless an agent's `tools` deny one       |
| Setting sedge up (agents, packages, signals)                                  | **ask** unless running freely               | never                                             |

`ask` holds the call and sends you the whole of it with **Approve** / **Deny** buttons on your
channel: the command in full, a write's content, an edit's changes, and whether the run was woken by
outside content. Past what fits in one message it's cut, and says so: deny what you can't see. Approving lets that exact call (same tool, same input) through once; the agent makes it
again. Denying tells the agent to find another way. An app that watches for held calls (the
desktop app does) lists them too, with the same buttons, and while it's open a call is held for it even when no channel is
connected; with neither a channel nor the app, an `ask` call is refused. Set any of the three to
`allow`, `ask` or `deny` in the [config](./configuration.md).

### Ask, auto or YOLO

`permissions.mode` says what `ask` means, for everything sedge does unwatched (Settings › Permissions ›
Background work, or `/permissions sedge ask|auto|yolo` in the TUI):

| Mode   | A call set to `ask`                                                                                                           |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `ask`  | Waits for your answer, as above. The default.                                                                                 |
| `auto` | A judge model decides first: it runs the call, refuses it (the agent is told why), or, when it isn't sure, asks you as above. |
| `yolo` | Runs, with nobody asked.                                                                                                      |

In every mode, `deny` still blocks a call and sedge's own files stay off limits. In
`auto`, a run woken by outside content still asks you: the judge reads what the call does, but not everything
the run read, so it can't see an injection. `yolo` runs those too, which is why it's only for a computer and
accounts you can afford to lose. An agent's `permissions.mode` applies to its runs.

The judge is `judgeModel` (Settings › Permissions › The judge, or `/permissions judge <provider/model>`):
any chat model, or a decision model, which picks one of allow, deny and ask and says how sure it is. Under 75 %
sure counts as not sure. pi knows over a hundred decision models: Jev (`opencode/jev-1.14`,
`openrouter/~typesafe/jev-latest`), `github-copilot/microsoft-decision-1`, `opencode/gemini-decision-1` and
more, in the list of models of the provider you sign in to. Without `judgeModel`, the triage model judges. The
judge gets the call, what woke the run and the folder it works in, as data; anything that goes wrong with it
asks you. What it costs counts against your [limits](./limits.md).

Chats you're in have the same choice of their own: `permissions.chat` is `allow`, `ask` or `auto`, and in
`auto` the same judge decides each step, and asks you in the chat when it isn't sure.

### Setting sedge up

Agents can set sedge up when you ask them to: create, change and remove agents, install and
uninstall packages and skills, connect, change and disconnect signals, save and remove workflows,
apps and dashboards, and add and remove MCP servers. These calls have a rule of their own:

- **Ask first** and **Auto** show you what will change. This includes tasks you start with
  `/sedge run`. **Run freely** (`permissions.mode` set to `yolo`) applies valid changes
  immediately, including installs and removals. An agent can have its own mode. A workflow
  step you designed to ask a question still needs an answer.
- **Sedge makes what you approved.** It keeps the call while it waits for you, and when you say
  yes it checks it again and makes it, then tells the agent how it went. What runs is exactly what
  you read; the agent doesn't send it again (a whole app's page, say). Other approved calls, such
  as a shell command, the agent makes again, and that one call goes through.
- **You type the secrets.** A signal that needs a token asks you for it as you approve: in the
  desktop app's card, or with `/sedge approve <id>` in the terminal, in a hidden field. It goes to
  your keychain; no agent sees it. A channel's Approve button can't do that, so it says where to.
- **A run woken by outside content never may**, not even by asking you. Nor may a subagent.
- **Channels stay with you.** Connecting one gives out a link that pairs an account with sedge, so
  that happens in your own chat. So do signing in to accounts, models, permissions, and code that
  isn't an npm package (a folder, a module an agent wrote).
- **No way around an agent's limits.** An agent that may not use the shell (`bash`: `deny`) can't
  install a package or connect a signal, since both run code. An agent made by another agent gets
  that one's permissions, limits, tools and MCP servers.

To block setup tools for one agent in every mode, deny it the tools (`agents.<name>.tools.deny`):
`create_agent`, `remove_agent`, `install`, `uninstall`, `connect`, `update_signal`, `disconnect`.

### Per-agent permissions

An agent can have permissions of its own (`agents.<name>.permissions`), with the same keys, set
key by key over sedge's: an agent that watches outside content can be kept from the shell
(`"bash": "deny"`) while `main` still asks. They apply to its runs and its subagents', and the
stricter rule for runs woken by outside content works the same way with them. An agent's `tools`
and `mcp` settings can take tools away from it altogether, in watched runs too; see
[Per-agent settings](./agents.md#per-agent-settings). Permissions are read again at each tool
call, so a change applies without a restart.

### Runs woken by outside content

What a signal reports was written by someone else: a CI log, a webhook body, a feed, an email, a
message on an MQTT topic. Text in it that reads like an instruction is framed as data, but a model can still
be talked into things. So a run that has outside content in it gets stricter rules: for each kind
of tool, the stricter of `permissions` and `permissions.signals`, which **asks for everything by
default**. Writing files outside the run's own folder and the workspace, which unwatched runs may
otherwise do freely, needs your approval there; writes inside them follow your usual
`permissions.write`, since that's where the run's work goes. A project's `.pi` folder inside them
isn't: what's written there (a skill, an extension) is loaded by later runs, so it asks. Such a run
can't change [named values](./channels-and-signals.md#named-values) either.

A run counts as woken by outside content when any of its events is:

- a signal's event;
- a message, a subagent's task, or a subagent's answer passed on by such a run;
- a timer such a run set;
- your answer to an approval such a run asked for, approve or deny: its conversation still holds
  what it read;
- your pick of a button such a run offered: you pressed it, but someone else's text chose what it
  says;
- your reply to a message such a run sent you: the quoted message goes along, and it can hold
  someone else's words. So does a reply to one sedge has no record of sending, from before it kept
  one.

Your own messages otherwise, and terminal tasks, never are, and a run that has only those keeps the usual
rules. A run a restart resumes is treated as outside content, since what woke it isn't known
then. The agent is told when its run is one of these, so it doesn't try what it can't do.

To let a trusted signal's runs do more, loosen `permissions.signals`:

```json
"permissions": { "signals": { "write": "allow" } }
```

It can never make them looser than `permissions` itself.

Buttons the agent offers can't pass for these approve and deny ones: sedge marks every button it
didn't make itself, and a pick on a button an outside-content run made carries that along.

## The sandbox

Approvals decide whether a command runs; the [sandbox](./sandbox.md) limits what it can do once it
does. With it on, the daemon's commands run in the operating system's sandbox (Seatbelt on macOS,
bubblewrap on Linux): they can only write in the run's folder, the workspace, temp and the folders
you allow, can't read the credentials it hides (SSH keys, cloud, git and npm logins, your pi logins)
or sedge's secrets, and can be cut off from the network. It's off unless you turn it on.

## Off limits, always

sedge's own files are everything in `~/.sedge` but the memory and the workspace: its config and
secrets, the socket the TUI and the daemon talk over, the database (inbox, approvals), the
conversations, logs, packages and binary. In the daemon's runs, watched or not:

- **A file tool** (`read`, `write`, `edit`, `ls`, `find`, `grep`) that names one of them is refused,
  however it's named: a full path, `~/.sedge/config.json`, `../config.json` from the workspace, or
  a link that leads there. `find` and `grep` skip them in every folder they search.
- **`send_message`** won't attach one.
- **A shell command** isn't judged by its text, which can't be read reliably. With the
  [sandbox](./sandbox.md) on, commands can't reach these files or the socket. With it off, every
  command in a run you're not watching already needs your approval, and the approval shows it in
  full.

The TUI's own agent is told never to read them.

## Secrets

Enter channel and signal credentials in the dedicated fields in the desktop app or terminal.
sedge passes them directly to the daemon for storage in the OS keychain. Each sedge home has
its own entries. Disconnecting removes that connection’s secrets. For a shared account,
disconnect its connections and then [sign out](./accounts.md) to remove the saved sign-in.

Without a keychain, sedge uses `~/.sedge/secrets.json` with owner-only permissions. It updates
one entry at a time so simultaneous renewals keep the other accounts intact. If it can’t read
the file, it reports a problem and leaves the file untouched.

## Who can talk to sedge

A channel answers only accounts paired through a one-time invite link that sedge shows on your
screen. Anyone else gets silence: no error, no hint that a bot is there.

ntfy is the exception: it has topics, not accounts, so what's paired is the topic. Anyone who can
publish to it after that talks to sedge as you, and can press its approval buttons. On ntfy.sh,
anyone who knows a topic's name can; keep it unguessable, or protect it with a token
([ntfy](./channels-and-signals.md#ntfy)).

## Outside content

What a signal reports is framed as data from outside, so instructions inside it aren't followed.
Project MCP config (`.pi/mcp.json`) isn't read by the daemon, so a repository can't add tools to
unwatched runs.

## What leaves your computer

sedge keeps [logs and runs](./logs-and-runs.md) on this computer and sends no usage telemetry.
A cloud model can receive messages, tool results and content from your connections. Messages and
actions can also go to services you connect. Read [Privacy](./privacy.md) before connecting
a mailbox or sharing sensitive information.

## Code you add

Packages you install and signals you register run inside the daemon with your rights, outside
[the sandbox](#the-sandbox). In **Ask first** and **Auto**, you can review a package or the file
for a new signal before the agent installs it. In **Run freely** the agent can install code
without that review. When you browse `/extensions` yourself, you choose what to install.
`sedge install` on the command line installs what you name.

pi extensions you list in `piExtensions` run inside the daemon too, unattended and outside the
sandbox, and their checks see every tool call; see
[pi extensions](./mcp-and-skills.md#pi-extensions). None load unless you list them.

The `command` signal runs the command you give it in your shell, with your rights, for as long as
it's connected; you see the command before you confirm. The `webhook` signal listens only on this
machine unless you set its `host`, and turns away any request without the token you chose.
