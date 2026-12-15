---
title: Configuration
description: config.json, the files in ~/.sedge, and environment variables.
---

Most things are set up by asking sedge in the TUI. The rest is `~/.sedge/config.json`.

`agents` (with each agent's own settings), `limits`, `notifications`, `permissions` and the
[models](#models) (`triageModel` too) are read again whenever they're used, so a change applies at
once. The rest (`workspace`, `connections`, `sandbox`, `piExtensions`, `dreaming`) is read when the
daemon starts: after editing those, restart it with `sedge stop && sedge start`.

Apps (like the desktop app) change settings through the daemon, which checks each change against
the config before saving it and says which ones wait for a restart. `connections`, `agents` and
`accounts` are changed by connecting, managing agents and signing in, not as raw settings.

## config.json

```json
{
    "workspace": "/Users/you/sedge-work",
    "dreaming": true,
    "permissions": { "bash": "ask", "write": "allow", "mcp": "ask" },
    "limits": { "runsPerHour": 30, "dailyCost": 5, "subagents": 6 },
    "agents": {
        "ci": { "purpose": "Watch the CI signal; tell me only when main breaks." }
    },
    "connections": {
        "telegram": { "kind": "telegram", "settings": {}, "secrets": ["token"] }
    }
}
```

| Setting                                      | What it does                                                                                                                                                                                                                                                                                                              | Default              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `model`                                      | The model the daemon's runs use, as `provider/model`, with `:level` for thinking. See [Models](#models).                                                                                                                                                                                                                  | pi's default         |
| `workspace`                                  | Where unwatched runs work (files they create land here).                                                                                                                                                                                                                                                                  | `~/.sedge/workspace` |
| `sandbox`                                    | Commands in the OS sandbox: `enabled`, `network`, `writable`, `hidden`. See [Sandbox](./sandbox.md).                                                                                                                                                                                                                      | off                  |
| `limits`                                     | What the agents may use: runs, tokens, money, subagents. See [Limits and costs](./limits.md).                                                                                                                                                                                                                             | unlimited            |
| `triageModel`                                | The model that triages signals with `triage` on, as `provider/model`.                                                                                                                                                                                                                                                     | see below            |
| `judgeModel`                                 | The model that judges calls in auto mode, as `provider/model`: a chat model, or a decision model such as `opencode/jev-1.14`.                                                                                                                                                                                             | the triage model     |
| `titleModel`                                 | The small model that names chats from their first message, as `provider/model`.                                                                                                                                                                                                                                           | the triage model     |
| `dreaming`                                   | The nightly memory review. `false` turns it off. See [Memory](./memory.md).                                                                                                                                                                                                                                               | on                   |
| `notifications`                              | What pops up and where: `enabled`, `system`, `kinds`, `terminal`. See [Notifications](#notifications).                                                                                                                                                                                                                    | on                   |
| `permissions.mode`                           | The **Background work** choice, also settable per agent with `agents.<name>.permissions.mode`. For a tool set to `ask`, `ask` (you answer), `auto` (a judge model decides, and asks you when it isn't sure) or `yolo` (Run freely, including setup changes and installs). See [Security](./security.md#ask-auto-or-yolo). | `ask`                |
| `permissions.chat`                           | Chats you're in (the TUI's, the desktop app's): `allow` runs tools and setup changes without approval, `ask` asks you before each one that does something, `auto` has the judge decide first. A chat can be told otherwise. See [Security](./security.md#chats-that-ask-first).                                           | `allow`              |
| `permissions.bash`                           | Shell commands in unwatched runs: `allow`, `ask` or `deny`.                                                                                                                                                                                                                                                               | `ask`                |
| `permissions.write`                          | File writes and edits in unwatched runs.                                                                                                                                                                                                                                                                                  | `allow`              |
| `permissions.mcp`                            | MCP tools and other tools in unwatched runs.                                                                                                                                                                                                                                                                              | `ask`                |
| `permissions.signals.bash`, `.write`, `.mcp` | The same, for runs woken by outside content; the stricter of the two applies. See [Security](./security.md#runs-woken-by-outside-content).                                                                                                                                                                                | `ask`                |
| `agents`                                     | Agents besides `main`, by name, each with its `purpose` and [settings of its own](#agents-own-settings). See [Agents](./agents.md).                                                                                                                                                                                       | none                 |
| `look`                                       | sedge's own `icon` (one emoji) and `color` (`#rrggbb`), as its tile and row show them in the desktop app; the other agents' are in their entries.                                                                                                                                                                         | none                 |
| `piExtensions`                               | pi extensions to load in the daemon's runs, by name or package. See [Extensions](./mcp-and-skills.md#pi-extensions).                                                                                                                                                                                                      | none                 |
| `icons`                                      | An emoji for a connector's card in the desktop app, by `kind:<name>`, `mcp:<server>`, `account:<name>` or `extension:<package>`. sedge sets them with `set_icon`.                                                                                                                                                         | none                 |
| `connections`                                | Channels and signals by name. Written by `connect`; edit with care.                                                                                                                                                                                                                                                       | none                 |
| `workflows`                                  | Workflows by name: graphs of what happens to an event ([Workflows](./workflows.md)). Written by the app and `save_workflow`.                                                                                                                                                                                              | none                 |
| `apps`                                       | Apps by name: each one's title, sources, signal, permissions, look and tile size ([Apps](./apps.md)). Their pages are in `apps/`. Written by the app and `save_app`.                                                                                                                                                      | none                 |
| `dashboards`                                 | Dashboards by name: pages of apps laid out as tiles on a 48-column grid of square cells, with an optional `background` (`fill`: a preset, `#rrggbb` or a gradient `{ kind, stops, angle?, at? }`; `pattern`; `picture`) ([Apps](./apps.md#dashboards)).                                                                   | none                 |
| `dashboardColumns`                           | The columns of the grid dashboards and app sizes are on: `48`. Set by sedge when it moved them from 24 columns (each doubled, so they look as they did); leave it.                                                                                                                                                        | set by sedge         |
| `accounts`                                   | Accounts signed in to with OAuth, by name; their tokens are in the keychain. Written by `sign_in`. See [Accounts](./accounts.md).                                                                                                                                                                                         | none                 |

Each connection has a `kind`, its `settings` (never secrets), `secrets` (the names of the
settings kept in the keychain), an optional `instruction` for a signal, an optional `agent` that
handles it (default `main`), and `enabled: false` to pause it. A signal can also have `match` and
`ignore` (regular expressions an event's text must or must not match), `labels` and `wakeOn` (for
triage to label each event, and the labels that wake the agent), `remember` (keep its latest value
as a [named value](./channels-and-signals.md#named-values) instead of waking the agent), `when` (a
condition on its
details, like `temperature > 30`), `throttle` (how long to stay quiet after an event, like `1h`),
`batch` (how long to hold its events and hand them over together, like `5m`), `debounce` (wait
until it's been quiet this long, then wake once, like `20s`, with `keep: last` or `all`), `per` (a
detail path that gives each value its own windows), `changes` (only when the value at a path
changes) and `triage: true`
(a cheap model decides which events need the agent); see
[Filtering, throttling and triage](./channels-and-signals.md#filtering-throttling-and-triage).
It can also have `reaction` (what it does by itself, with no model: `send`, `set`, `run`, `wake`;
see [Reactions](./channels-and-signals.md#reactions)), `once: true` or `until` (a date-time) to
turn itself off ([Signals that end themselves](./channels-and-signals.md#signals-that-end-themselves)),
and `thread: "own"` for a conversation of its own
([A signal's own conversation](./channels-and-signals.md#a-signals-own-conversation)).

For a [website availability watch](./channels-and-signals.md#weather-and-service-outages),
use `kind: "uptime"` with a public HTTPS `url` in `settings`. Optional settings include
`minutes` between checks (1–1440, default 5), `failures` in a row (1–100, default 2)
and `events` (`Outages and recoveries`, `Outages only` or `Recoveries only`).

For [this computer](./channels-and-signals.md#your-network-and-this-machine), use
`kind: "system"` and set `events` to one of `Low battery`, `Low disk space`, `Power changes`,
`Wake from sleep`, `Screen lock`, `App changes`, `Drives` or `Network changes`. Leave it
unset to combine alerts. For example, `{"events":"Low battery","battery":15}` watches
just the battery threshold.

For [device presence](./channels-and-signals.md#your-network-and-this-machine), use
`kind: "presence"` with a `device` name or address, or a `mac` address. For Bonjour, use
an exact service name as `device` and set `events` to `AirPrint printer`, `Secure printer`,
`AirPlay device` or `Google Cast device`. Set `seconds` between checks (default 60,
minimum 5 for Bonjour) and `away` in minutes before reporting a departure (default 5).

For [meter readings](./channels-and-signals.md#reading-a-device), `kind: "modbus"`
supports an `addresses` list alongside `address`. For example,
`{"host":"meter.local","address":0,"addresses":["Kitchen=5","Patio=8"]}` watches
three readings with the same format and scale. Add up to 31 entries. Each can override
the kind (`holding`, `input`, `coil`, `discrete`), number format (`uint16`, `int16`,
`uint32`, `int32`, `float32`), word order (`swap` or `noswap` for 32 bits), scale and
minimum change. For example, `"Patio=8 input int16 scale=0.1 change=0.5"` reports changes
of at least 0.5 after scaling. Coils and discrete inputs are on or off.

For [Slack](./channels-and-signals.md#watch-a-slack-channel), `slack-channel` and
`slack-activity` accept a Slack channel ID or channel link in `channel`. In `slack-channel`
you can set `channel` to a Slack message link to follow the replies to just that message.

For a [Discord channel](./channels-and-signals.md#discord), `kind: "discord-channel"`
accepts a server channel link, message link or numeric channel ID in `channel`.
Set `live: true` to use Gateway events. The default is to check every
15 seconds. Choose `events` from `All posts`, `Bot mentions`, `Keywords` and
`Mentions or keywords`. For either keyword option, supply a `keywords` list like
`["opening hours","new event"]`.

## Limits

Every limit is off until you set it. `limits` is read again whenever config.json changes, so a new
limit applies without a restart.

| Limit                | What it caps                                                 |
| -------------------- | ------------------------------------------------------------ |
| `limits.runsPerHour` | Runs in the last hour, for each agent with its subagents.    |
| `limits.dailyTokens` | Tokens across all agents today, triage included.             |
| `limits.dailyCost`   | Money across all agents today, at the models' listed prices. |
| `limits.subagents`   | Subagents one agent can have working at once.                |

An agent can have limits of its own (`agents.<name>.limits`): see
[Agents' own settings](#agents-own-settings).

What happens when one is reached, and how to spend less to begin with:
[Limits and costs](./limits.md).

## Notifications

What the daemon and the TUI tell you about, and where it pops up. Read again whenever config.json
changes.

| Setting                       | What it does                                                                                                                       | Default         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `notifications.enabled`       | `false` turns every pop-up and terminal notification off (the TUI still shows notices in the chat).                                | `true`          |
| `notifications.system`        | The daemon's OS notifications: `auto` only while no desktop app is open, `always`, or `never`.                                     | `auto`          |
| `notifications.kinds`         | `message`, `approval`, `finished`, `goal`, `problem`, each `true` or `false`. A message pops up only when no channel delivered it. | all on          |
| `notifications.terminal`      | The TUI's terminal notifications (OSC 9), for what nothing else pops up.                                                           | `true`          |
| `agents.<name>.notifications` | That agent's own `enabled`, `system` and `kinds`, over the ones above key by key, for its notices (its subagents' too).            | the global ones |

`{ "agents": { "ci": { "purpose": "…", "notifications": { "kinds": { "message": false, "finished": false } } } } }`
mutes everything from `ci` but problems and approvals. Muting stops only pop-ups: the notices still
reach the TUI and the desktop app.

What makes a notice and where each shows up: [Notifications](./notifications.md).

## Sandbox

| Setting            | What it does                                                  | Default |
| ------------------ | ------------------------------------------------------------- | ------- |
| `sandbox.enabled`  | Runs the daemon's commands in the operating system's sandbox. | off     |
| `sandbox.network`  | Whether commands may connect anywhere.                        | `true`  |
| `sandbox.writable` | More folders it may write to.                                 | none    |
| `sandbox.hidden`   | More files and folders nothing in it may read.                | none    |

It's set when the daemon starts; restart after changing it. See [Sandbox](./sandbox.md).

## Models

The daemon's runs use pi's default model (the one `/model` picks in the TUI, at its thinking level)
unless you choose another. Three places can, and the most specific wins:

| Where                      | For                                                                    |
| -------------------------- | ---------------------------------------------------------------------- |
| `connections.<name>.model` | Runs a channel or signal wakes on its own (when it's the only source). |
| `agents.<name>.model`      | That agent's runs. See [Agents](./agents.md).                          |
| `model`                    | Every other run: main, and agents without their own.                   |

Each is `provider/model` as `/model` lists it, and may end in a thinking level (`off`, `minimal`,
`low`, `medium`, `high`, `xhigh`, `max`), as `--model` takes it: `"anthropic/claude-opus-5-5:medium"`.
Without one, the run thinks at its agent's `thinking` level when it has one
([Agents' own settings](#agents-own-settings)), else at your default's. A model you aren't logged
in to is skipped, with a warning in the log, and the run uses the default.

You don't need to edit the file: ask the TUI's agent ("run Telegram on Opus at medium"), which uses
`set_model` and asks you first, or send `/model` on a channel ([Channels and signals](./channels-and-signals.md#models)).
They apply from the next run, without a restart. `/model` in the TUI changes only the TUI's session
(and pi's default, which the daemon follows where nothing else is set).

## Triage model

Without `triageModel`, triage uses the cheapest priced model of your default model's provider; if
the provider lists no prices (a subscription), one whose name says it's small (`mini`, `haiku`,
`flash`, …); and failing that, your default model. Set it (`"triageModel": "openai/gpt-5-mini"`) to
choose. An agent's `triageModel` triages its own signals (and judges its goals) instead.

A decision model can triage too (`"triageModel": "opencode/jev-1.14"`): it answers whether events need the
agent, with a probability, and picks each event's label. Below 40 % it lets them be; anything it isn't sure
of, or can't answer, wakes the agent.

## Agents' own settings

Each agent in `agents` can have settings of its own. Each one left out falls back to sedge's, and
`main` always has sedge's. See [Per-agent settings](./agents.md#per-agent-settings) for an example.

| Setting                     | What it does                                                                                                                                                                                                                               | Default            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `agents.<name>.purpose`     | What it's for, in your words. It reads this at the start of every run.                                                                                                                                                                     | required           |
| `agents.<name>.icon`        | One emoji for it, and `agents.<name>.color` its colour as `#rrggbb`: its tile and row in the desktop app. sedge's own are `look`.                                                                                                          |
| `agents.<name>.model`       | Its model, as `provider/model`, with `:level` for thinking. Must be one you're logged in to.                                                                                                                                               | `model`            |
| `agents.<name>.thinking`    | How hard its runs think: `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. A level written on the run's model wins.                                                                                                             | pi's default level |
| `agents.<name>.triageModel` | The model that triages its signals and judges its goals.                                                                                                                                                                                   | `triageModel`      |
| `agents.<name>.workspace`   | Where its runs that don't come from a terminal work: its events, timers, messages posted from an app, approvals' answers, its reactions' commands. Absolute or starting with `~`; made when missing. Writable for its runs in the sandbox. | `workspace`        |
| `agents.<name>.permissions` | `bash`, `write`, `mcp` and `signals` as in `permissions`, key by key over sedge's, for its runs and its subagents'.                                                                                                                        | `permissions`      |
| `agents.<name>.limits`      | `runsPerHour` and `subagents` replace sedge's for it; `dailyTokens` and `dailyCost` are a budget of its own, on top of sedge's (which still caps the total). When its budget runs out, only its automated work waits.                      | `limits`           |
| `agents.<name>.tools`       | `allow` (only these) or `deny` (never these) tool names. `send_message`, `tell` and `tool_search` always stay. MCP tools go by `mcp`, though `deny` can name one.                                                                          | every tool         |
| `agents.<name>.mcp`         | `allow` or `deny` MCP servers, by their names in `mcp.json`: their tools (`mcp__<server>__<tool>`) are refused otherwise.                                                                                                                  | every server       |

They're read again whenever they're used, so a change applies from the next run (permissions and
tools from the next tool call), without a restart. A tool an agent may not use isn't offered to its
model, and is refused with the setting named if it's called anyway.

## Files

Everything lives in `~/.sedge` (or `SEDGE_HOME`):

| Path                   | What                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `config.json`          | The settings above.                                                                                         |
| `sedge.sock`           | The socket the TUI and the daemon talk over (a named pipe on Windows).                                      |
| `daemon.lock`          | Holds the running daemon's process id, so only one runs.                                                    |
| `memory/`              | `main`'s [memory](./memory.md), with `MEMORY.md` as its index; each agent's is in `memory/agents/<name>/`.  |
| `workspace/`           | Where unwatched runs work.                                                                                  |
| `background/`          | The output of [background commands](./agents.md#background-commands), kept a week after they end.           |
| `sedge.db`             | Inbox, timers, outbox, approvals.                                                                           |
| `agent/durable.sqlite` | The agent's conversations.                                                                                  |
| `packages/`            | Installed packages of channels and signals.                                                                 |
| `kinds/`               | Signals and channels you registered.                                                                        |
| `logs/`                | `daemon.log`, and the [logs and runs](./logs-and-runs.md) `sedge dash` shows (`sedge.jsonl`, `runs.jsonl`). |
| `bin/`                 | The standalone install.                                                                                     |
| `secrets.json`         | Secrets, only on machines without a keychain.                                                               |

Model logins, `models.json`, `mcp.json` and skills are pi's, in `~/.pi/agent`.

## Environment variables

| Variable                    | What it does                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SEDGE_HOME`                | Use another folder than `~/.sedge` (a second, separate sedge).                                                                                                                                                                                                                                                                                                                                |
| `SEDGE_NO_UPDATE`           | Set to `1` to only report updates instead of installing them.                                                                                                                                                                                                                                                                                                                                 |
| `SEDGE_NO_AUTOSTART`        | Set to `1` so `sedge` doesn't start the daemon when none runs (the desktop app does).                                                                                                                                                                                                                                                                                                         |
| `SEDGE_SECRET_INPUT`        | Set by the desktop app: it shows a hidden field for a secret a tool asks for (a token, a password).                                                                                                                                                                                                                                                                                           |
| `SEDGE_SHELL_INPUT`         | Set by the desktop app: it can answer what a `!` command asks.                                                                                                                                                                                                                                                                                                                                |
| `SEDGE_BROWSER_SCALE`       | The density sedge's browser draws at (`2` on a Mac, `1` elsewhere): the desktop Browser view is as sharp as it.                                                                                                                                                                                                                                                                               |
| `SEDGE_AGENT_DIR`           | Another pi agent folder for the daemon: logins, models, `mcp.json`, MCP sign-ins, skills.                                                                                                                                                                                                                                                                                                     |
| `SEDGE_CODING_AGENT_DIR`    | The agent folder the TUI uses (logins, models, settings, themes); default `~/.pi/agent`.                                                                                                                                                                                                                                                                                                      |
| `SEDGE_SECRET_STORE`        | `file` keeps secrets in `~/.sedge/secrets.json` (owner-only) instead of the OS keychain.                                                                                                                                                                                                                                                                                                      |
| `SEDGE_REGISTRY`            | The npm registry to check for updates.                                                                                                                                                                                                                                                                                                                                                        |
| `SEDGE_GOOGLE_EXCHANGE`     | Optional. Set to `testing` on the daemon to offer invited testers [Google identity sign-in through auth.sedge.sh](./accounts.md#shared-google-sign-in). The exchange sees codes and tokens at sign-in and renewal. Off by default. The separate `review` mode works only for a designated Gmail reviewer and handles full Gmail tokens. For normal use, Gmail requires your own registration. |
| `SEDGE_MICROSOFT_CLIENT_ID` | Public Microsoft application ID for desktop [account sign-in](./accounts.md#client-ids). Set it for the daemon or at build time.                                                                                                                                                                                                                                                              |
| `SEDGE_GITHUB_CLIENT_ID`    | Optional **public** GitHub OAuth app ID for [device sign-in](./accounts.md#github). Set it for the daemon or when building a release. Keep client secrets and access tokens out of this variable.                                                                                                                                                                                             |
| `SEDGE_GITHUB_API`          | The GitHub API to check standalone releases against.                                                                                                                                                                                                                                                                                                                                          |
| `SEDGE_LLAMA_SERVER`        | Your own `llama-server` for [models on your computer](./models.md), instead of the one sedge fetches.                                                                                                                                                                                                                                                                                         |
| `SEDGE_AZ`                  | Where Microsoft's Azure CLI (`az`) is, when sedge doesn't find it ([Azure with your Microsoft account](./models.md#azure-openai-and-microsoft-foundry)).                                                                                                                                                                                                                                      |
| `HF_ENDPOINT`               | A mirror of Hugging Face to find and download those models from.                                                                                                                                                                                                                                                                                                                              |

The Windows release workflow has separate [signing settings](./development.md#signing-windows-releases).
They affect builds only. `SEDGE_WINDOWS_PUBLISHER` enables signing. `SEDGE_SIGNING_TENANT_ID`,
`SEDGE_SIGNING_SUBSCRIPTION_ID`, `SEDGE_SIGNING_CLIENT_ID`, `SEDGE_SIGNING_ENDPOINT`,
`SEDGE_SIGNING_ACCOUNT` and `SEDGE_SIGNING_PROFILE` identify the signing service. The jobs set
`SEDGE_SIGNTOOL`, `SEDGE_SIGNING_DLIB`, `SEDGE_SIGNING_METADATA`, `SEDGE_SIGNED_FILE`,
`SEDGE_WINDOWS_X64_SHA256` and `SEDGE_WINDOWS_ARM64_SHA256` for the build tools.
