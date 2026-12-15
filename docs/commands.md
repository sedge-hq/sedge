---
title: Commands
description: Commands for the terminal and the TUI, and the tools the agents use.
---

## Command line

| Command                      | What it does                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `sedge [message]`            | Open the TUI; starts the daemon in the background if needed.                                 |
| `sedge -p "<prompt>"`        | Print one reply and exit.                                                                    |
| `sedge dash [tab] [agent]`   | The dashboard, full screen: agents, inbox, runs, outbox, timers, memory, logs.               |
| `sedge start`                | Start the daemon, through its login service if it has one. `--service` sets that up.         |
| `sedge stop`                 | Stop the daemon now, and remove the login service; a run cut short resumes at next start.    |
| `sedge update`               | Update now. `--check` only says whether there's a new version. The desktop app's updates it. |
| `sedge connectors [words]`   | Browse offline. Try `sedge connectors watch Slack` or `sedge connectors chat on Slack`.      |
| `sedge install <package>`    | Install a connector by short name (`weather`), a package by name, or a local folder.         |
| `sedge uninstall <package>`  | Remove a whole package. Disconnect every kind it provides first.                             |
| `sedge doctor`               | Check the setup: config, daemon, channels and signals, models, sandbox. Changes nothing.     |
| `sedge emit <signal> <text>` | Hand a signal an event from a script, as if it had reported it; `--details '<json>'`.        |
| `sedge events <signal>`      | A signal's latest events and what became of each. `-f` keeps printing new ones.              |
| `sedge uninstall`            | Remove sedge; asks first (`--yes` doesn't). `--keep-data` keeps your data, not the binary.   |
| `sedge pi <command>`         | pi's own commands: `install`, `remove`, `list`, `config`, `mcp`, …                           |
| `sedge completions <shell>`  | Print tab completion for `bash`, `zsh`, `fish` or `powershell`.                              |
| `sedge manual [query]`       | Look something up in these docs, which sedge carries. `man sedge` for the man page.          |
| `sedge read-pdf <file>`      | Print a PDF's text by page as JSON, and the pages that are only pictures as PNGs.            |
| `sedge secret <name>`        | Print an MCP server's key from the keychain; `mcp.json` runs it for servers sedge added.     |
| `sedge --version`, `--help`  |                                                                                              |

Every command takes `--help` (`sedge dash --help`, `sedge install --help`). The TUI and `-p` also
take the agent's options (`--model`, `--continue`, `--resume`, `--thinking`, …); `sedge pi --help`
lists them.

`sedge start` waits up to a minute for the background service to open its socket, then up to
30 seconds for a reply. If it reports **No response yet**, the service may still be starting.
Run `sedge doctor` to check its status or see `~/.sedge/logs/daemon.log` for details.

The [Linux desktop installer](./desktop.md#linux) also accepts `./install.sh --system` for an
administrator-managed installation. Add `--uninstall` to remove that copy.

### The manual

sedge carries these docs inside it, cut into parts: each section, and each setting, command and
tool. Search by task with `sedge manual price drop` to find the matching connector
even before you install its package. `sedge manual throttle` (or any words like
`sedge manual too many events from a signal`) prints
the parts that match best, best first, each with an id; `sedge manual <id>` prints one in full, and
`sedge manual` alone lists them all. The agents look things up in the same parts with their
`manual` tool, which also knows the channels and signals you've installed.

`man sedge` shows the commands and the configuration as a man page. The install script puts it in
`~/.sedge/share/man/man1`, where `man` finds it beside `~/.sedge/bin` on your PATH (if you set
`MANPATH` yourself, the script offers to add it there), and sedge rewrites it after each update.
npm installs it with the package. `sedge manual --roff` prints it.

### Tab completion

`sedge completions <shell>` prints a script that completes commands, the dashboard's tabs and the
TUI's flags. The install script sets it up for you: it writes the scripts to
`~/.sedge/completions` (fish's to `~/.config/fish/completions`), offers to load them from your
startup file, and sedge rewrites them after each update. Otherwise, load it from your shell's
startup file:

```sh
# zsh: in ~/.zshrc
source <(sedge completions zsh)
# bash: in ~/.bashrc
source <(sedge completions bash)
# fish
sedge completions fish > ~/.config/fish/completions/sedge.fish
```

## In the TUI

| Command                               | What it does                                                                                                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/sedge`                              | Open the dashboard: agents, inbox, runs, outbox, timers, memory, logs ([Agents](./agents.md)).                                                                                                      |
| `/sedge <tab> [agent]`                | Open the dashboard on a tab (agents, inbox, runs, outbox, timers, memory, logs), for one agent if you name it. In the desktop app's chat it opens the matching page.                                |
| `/sedge status`                       | Show sedge's version and what it's working on.                                                                                                                                                      |
| `/sedge setup`                        | Choose a model, set separate approval defaults for new chats and background work, then start with an editable message or a blank chat.                                                              |
| `/sedge starters`                     | Pick a first message, app, dashboard or workflow. Edit the draft before sending it.                                                                                                                 |
| `/sedge run <task>`                   | Run a task in the background; you're told when it's done. `/sedge bg` still works.                                                                                                                  |
| `/sedge tell`                         | Choose an agent by name and purpose, then type your task.                                                                                                                                           |
| `/sedge tell <agent> <task>`          | Give a task to one agent; you're told when it's done.                                                                                                                                               |
| `/sedge approve <id>`                 | Allow an action an agent is waiting on (the id is in its notice), typing any secret it needs, as a channel's Approve button does ([Notifications](./notifications.md)).                             |
| `/sedge deny <id>`                    | Refuse an action an agent is waiting on; it tries another way.                                                                                                                                      |
| `/sedge stop`                         | Stop sedge; a task cut short resumes at the next start.                                                                                                                                             |
| `/goal [rounds] <goal>`               | Keep going, turn after turn, until a judge says the goal is met (default 10 rounds).                                                                                                                |
| `/permissions [ask\|auto\|free]`      | Whether this chat asks you before it runs tools, has the judge decide (`auto`), or runs them ([Security](./security.md#chats-that-ask-first)). `default …` sets it for every chat.                  |
| `/permissions sedge ask\|auto\|yolo`  | What sedge does unwatched when a step would ask you ([Security](./security.md#ask-auto-or-yolo)).                                                                                                   |
| `/permissions judge <provider/model>` | The model that judges in auto mode: a chat or a decision model.                                                                                                                                     |
| `/goal stop`                          | Stop working toward the goal.                                                                                                                                                                       |
| `/workflows [name]`                   | Your [workflows](./workflows.md) as outlines with their last run; with a name, its latest runs step by step.                                                                                        |
| `/connectors [words]`                 | Find and set up a channel or signal. Try `/connectors rain` or `/connectors matrix`. [Connect a service](./channels-and-signals.md#connect-one)                                                     |
| `/extensions [words]`                 | Browse and install chat extensions. `/extensions setup [name]` opens setup, with optional model guidance, local instructions and actions to review. [Extensions](./mcp-and-skills.md#pi-extensions) |
| `/skills`                             | Your [skills](./mcp-and-skills.md#add-skills), and where each came from.                                                                                                                            |
| `/apps`                               | Your [apps](./apps.md) and dashboards. The desktop app shows them; here, ask sedge to change them.                                                                                                  |
| `/local-models [words]`               | Search, filter by size, type and fit, load more results and manage downloads ([Models](./models.md)).                                                                                               |
| `/endpoints [address]`                | Servers of your own that speak OpenAI's API: add, remove ([Models](./models.md#add-an-endpoint)).                                                                                                   |

In `/sedge starters`, type to filter the list. Press **←** or **→** to change pages, **↑** or **↓** to
move between ideas and **Enter** to edit one in your chat. **Esc** goes back.

![Searchable ideas for chats, workflows, apps and dashboards](./screenshots/tui-starters.svg)

All of pi's commands work too (`/login`, `/model`, `/mcp`, …), in the desktop app's chat as well:
see [Commands in the app](./desktop.md#commands-in-the-app).

The daemon's [notifications](./notifications.md) show up in the chat as they come: messages,
approvals (with their `/sedge approve` and `/sedge deny`), finished work, goals and problems.

## Tools the TUI's agent has

Ask in your own words. The chat's [approval setting](./security.md#chats-that-ask-first)
covers setup changes too. Ask first and Auto show you a preview. Run freely applies them without
another prompt. You still enter credentials privately.

| Tool                 | What it does                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `channels`           | What sedge talks to you on, and the channel kinds installed.                                   |
| `signals`            | What wakes sedge, what it does for each, and the signal kinds installed.                       |
| `find_packages`      | Find official connectors locally. `npm:words` sends a community search to npm.                 |
| `install`            | Install a package of channels and signals.                                                     |
| `uninstall`          | Remove a package after disconnecting what it provides.                                         |
| `connect`            | Connect a channel or signal, for an agent if you name one; asks for secrets in a hidden field. |
| `invite`             | A new one-time pairing link for a channel.                                                     |
| `update_signal`      | Change a signal's instruction, filters, windows or triage.                                     |
| `set_icon`           | Give a channel or signal kind, MCP server, account or extension an emoji for its card.         |
| `disconnect`         | Remove its settings, secrets, pairings and saved signal state.                                 |
| `create_signal`      | Register a signal or channel module it wrote (you review it first).                            |
| `agents`             | The daemon's agents, what each handles, and how each is doing.                                 |
| `create_agent`       | Create or change an agent: its purpose, what it handles, and its own settings.                 |
| `remove_agent`       | Remove an agent.                                                                               |
| `tell_agent`         | Hand an agent a task and wait for its answer.                                                  |
| `inbox`              | What woke which agent, from where, and how it went.                                            |
| `outbox`             | What the agents sent you, and whether it arrived.                                              |
| `timers`             | The follow-ups and schedules the agents set.                                                   |
| `state`              | The named values (`mode = away`), who set them and when.                                       |
| `set_value`          | Set a named value as you, or forget it.                                                        |
| `models`             | The models the daemon, each agent and each channel or signal use.                              |
| `set_model`          | Set one of those, with a thinking level if you like.                                           |
| `mcp_servers`        | The MCP servers the daemon connected, and a server's tools: for an `mcp` signal.               |
| `signal_events`      | What became of a signal's last events: why it woke, or didn't.                                 |
| `workflows`          | The [workflows](./workflows.md) as outlines, what's wrong with each, and its last run.         |
| `save_workflow`      | Create or replace a workflow.                                                                  |
| `remove_workflow`    | Remove a workflow; its unfinished runs stop.                                                   |
| `run_workflow`       | Start a workflow by hand, with an event of your words.                                         |
| `workflow_runs`      | A workflow's latest runs, step by step: which filter stopped one, what a decision picked.      |
| `answer_workflow`    | Answer a run's Ask me with what you said: yes or no.                                           |
| `export_workflow`    | Write a workflow to a `.sflow` file to share.                                                  |
| `import_workflow`    | Add a workflow from a `.sflow` file.                                                           |
| `workflow_templates` | The workflows installed packages offer, and what each asks for.                                |
| `add_workflow`       | Add a package's workflow with your settings.                                                   |
| `skills`             | Your skills, what each is for and where it came from.                                          |
| `find_skills`        | Search skills.sh for skills by words.                                                          |
| `install_skill`      | Install skills from GitHub. Ask first or Auto lets you review each SKILL.md.                   |
| `remove_skill`       | Remove a skill.                                                                                |
| `update_skills`      | Install skills again where they changed at their source.                                       |
| `test_signal`        | Try an event against a signal, step by step, without doing anything.                           |
| `accounts`           | The accounts signed in to (Google, GitHub, Slack …), and what uses each.                       |
| `sign_in`            | Sign in to an account in your browser, any OAuth service too.                                  |
| `sign_out`           | Forget an account and its tokens.                                                              |
| `manual`             | Search and read these docs, and the installed kinds' settings and actions.                     |
| `apps`               | Your [apps](./apps.md) and dashboards.                                                         |
| `app`                | One app's entry and page, to change it or answer about it.                                     |
| `app_records`        | An app's records (the cards of a board, the rows of a table).                                  |
| `save_app`           | Make or replace an app: its entry and its files, built first, or a page.                       |
| `remove_app`         | Remove an app with its page and records.                                                       |
| `save_dashboard`     | Make or change a dashboard of apps.                                                            |
| `post_to_app`        | Put a record into an app, or change one.                                                       |
| `app_page`           | Read, use or check the layout of an app open in the desktop app (ui-sdk's agent bridge).       |
| `add_mcp_server`     | Add an MCP server to `mcp.json`, its keys to the keychain (you enter the keys).                |
| `remove_mcp_server`  | Remove an MCP server and its keys.                                                             |
| `web_fetch`          | Read a web page as Markdown, or an API's JSON.                                                 |
| `browser`            | Drive sedge's [browser](./browser.md): one agent-browser command per call.                     |

## Tools the daemon's agent has

The [background mode](./security.md#ask-auto-or-yolo) applies to setup tasks too.
An agent can have its own mode. Runs woken by outside content and subagents cannot change setup.

| Tool                                            | What it does                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `send_message`                                  | The only way to reach you: text, buttons (`choices`), `files`.                              |
| `tell`                                          | Message another agent; its answer comes back as an event.                                   |
| `subagent`                                      | Start a helper on one task; its answer comes back as an event.                              |
| `subagents`                                     | A pool of helpers in stages, each result checked; one report comes back.                    |
| `set_goal`                                      | Keep working toward a goal, round after round, until a judge says it's met.                 |
| `run_in_background`                             | Run a command in the background; its end wakes the conversation.                            |
| `get_state`, `set_state`                        | Read and set [named values](./channels-and-signals.md#named-values).                        |
| `set_timer`                                     | A follow-up (`in`, `at`), a schedule (`cron`, ending at `until`), or `startup`.             |
| `act`                                           | Do a connection's [action](./channels-and-signals.md#actions).                              |
| `manual`                                        | Search and read these docs, and the installed kinds.                                        |
| `list_timers`, `cancel_timer`                   | See and cancel this conversation's timers.                                                  |
| `signals`, `find_packages`                      | See the signals connected and the kinds there are, and search npm for more.                 |
| `create_agent`, `remove_agent`                  | Make, change or remove an agent.                                                            |
| `install`, `uninstall`                          | Add or remove a package from npm.                                                           |
| `connect`, `update_signal`, `disconnect`        | Connect, change or remove a signal (you enter required secrets).                            |
| `workflows`, `save_workflow`, `remove_workflow` | See, create, change or remove a [workflow](./workflows.md).                                 |
| `find_skills`, `install_skill`, `remove_skill`  | Search skills.sh, and install or remove a skill.                                            |
| `apps`, `app`, `save_app`, `remove_app`         | See, make, change or remove an [app](./apps.md).                                            |
| `save_dashboard`, `remove_dashboard`            | Make, change or remove a dashboard of apps.                                                 |
| `post_to_app`, `app_page`                       | Write into an app; read and use one that's open in the desktop app.                         |
| `add_mcp_server`, `remove_mcp_server`           | Add or remove an MCP server (you enter required keys).                                      |
| `web_fetch`                                     | Read a web page as Markdown; in runs woken by outside content, it asks as MCP tools do.     |
| `browser`                                       | Drive sedge's [browser](./browser.md); it asks as MCP tools do.                             |
| `recall`                                        | Search all past conversations.                                                              |
| `history`                                       | What became of a signal's last events, or a workflow's last runs, that never woke an agent. |
| `tool_search`                                   | Find tools of MCP servers, and the ones that set sedge up.                                  |
| `read`, `write`, `edit`, `bash`                 | Files and the shell (see [Security](./security.md)).                                        |
| `ls`, `find`, `grep`                            | Look around without the shell; each says when it left results out.                          |

On Windows the shell tool is `powershell` instead of `bash`. A [subagent](./agents.md#subagents)
has all of these except `send_message`, `tell`, `subagent`, `subagents`, `set_goal`, `run_in_background`, `set_state`, the timer tools and the ones that set sedge up; it does have `web_fetch` and `browser`. `act`
lists only the actions of channels and signals that are running.
