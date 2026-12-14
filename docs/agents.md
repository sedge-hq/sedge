---
title: Agents
description: Give sedge more than one agent, each with a purpose of its own, and see what each is doing.
---

`main` is sedge itself: it talks with you and handles whatever no other agent does. You can add
agents for work that runs on its own: one that watches your CI, one that reads a feed, one that
looks after a project.

## What an agent is

- **A name and a purpose**, in your words: what it watches or does, when to bother you, what to
  hand to `main`. It reads its purpose at the start of every run.
- **Its own conversation**, durable like `main`'s, so its context stays its own.
- **Its own memory**: a folder inside `~/.sedge/memory/agents/<name>/`, with its own `MEMORY.md`.
  The nightly [dream](./memory.md) tidies every agent's memory.
- **The channels and signals you give it.** What they bring wakes that agent instead of `main`.

Agents run side by side, as many as have work, and each one handles one run at a time.

## Make one

Ask in the TUI:

> make an agent that watches the CI signal and only tells me when main breaks

Sedge uses `create_agent` to save a name and a purpose. It shows you a preview in Ask first
and Auto. Run freely saves the agent immediately.
In the desktop app you can also make one yourself: **New agent** on the Agents page (or the **+**
beside Pinned in the sidebar), or New agent where a channel or signal picks who handles it.
Try Planner, Researcher or Editor to fill in an example. Edit the purpose and check how the name
will look before you choose **Create agent**. Leave the model on sedge’s default or choose one
of your own. Ask the same way to change its purpose, give it another channel or signal, or remove it. In the
desktop app, search **Agents** by name or purpose. Choose **Chat** to talk to one and
**Manage** for its conversations, settings and use. A conversation stays in its own tab while
you switch between agents. Use `/sedge tell` in the terminal to pick an agent and write a
task for it. Right-click one, or a pinned agent in the sidebar, to open its
conversation, settings, what it did (Activity) or what it remembers (Memory), to change its icon
and colour, to pin it, or to delete it. sedge is pinned until you unpin it. Ask sedge to give an agent
an emoji and a colour, or set them yourself (`icon` and `color` in its entry).
Removing an agent gives its channels and signals back to `main` and stops its timers; its memory
folder stays.

You can also ask an agent itself, from your phone or in its conversation: "make an agent for my
CI". Agents can create, change and remove agents, install and uninstall packages, and connect,
change and disconnect signals. The background approval mode applies. Under **Manage**, choose
**Ask first**, **Auto** or **Run freely** for this agent, or **Use default** to inherit the
background setting. You still enter required secrets yourself. [Security](./security.md#setting-sedge-up) has the limits. Subagents can't.

## How agents talk

Each agent has a `tell` tool. A message from one agent goes into the other's inbox and wakes it,
like any event; the answer comes back the same way. An agent that finds something you need to
know can tell you itself (`send_message`) or hand it to `main`.

Messages from an agent other than `main` reach you with its name in front ("**ci**: main is red
again"), on the channel you last wrote from, or on a channel that belongs to it.

From the TUI you can hand any agent a task and wait for the answer (`tell_agent`), or fire and
forget: `/sedge tell ci check the last three runs`.

## Subagents

An agent can split a job into parts and hand each to a subagent (`subagent`): a helper with a
conversation of its own, started for one task. Ask `main` to check five repositories and it can
start five subagents, one per repository, which all work at the same time.

The agent doesn't wait for them. It ends its run, stays free for your messages, and each
subagent's answer arrives in its inbox as a new event, like a reply to `tell`. A subagent that
fails reports that instead.

A subagent has the tools of the agent that started it, behind the same approvals, and can read
its memory. It can't message you or other agents, set timers, set sedge up or start subagents of its
own: it only does its task and answers. When a call needs your approval, the request comes from the
subagent, and it carries on where it stopped once you answer.

Subagents' events and runs show up in `sedge dash` under the agent that started them
(`main#sub:3f2a9c1d`). A background task from the TUI (`/sedge run`) can't start subagents, because
nobody hears what arrives after it ends; a task you hand an agent with `/sedge tell` or
`tell_agent` runs in that agent's conversation, and can. [`limits.subagents`](./limits.md) caps how many one agent has working at
once, and `limits.runsPerHour` counts an agent's subagents with it.

For work in steps, an agent starts a **pool** (`subagents`): tasks with a `stage` each, where a
stage starts once the one before is done and its tasks are given what the earlier stage found
(gather the data, then write the report). With a `check` (what a good result looks like), a
separate subagent, one that didn't do the work, checks each result against it; a result that
fails gets one more go with the checker's words, and at the end the checker reads the whole. The
agent hears once, when everything is done, with every result and every verdict.

## Goals

An agent can keep at something until it's done (`set_goal`: "until the tests pass", "until the
report is in the shared folder"). After each of its turns, a cheap model (triage's) reads the
answer and judges whether the goal is met, blocked (it needs you), or should go on; until then the
agent is woken for another round, up to `rounds` (10 by default). It tells you when it's met or
stuck. When the judge's answer can't be read, the goal stops there as blocked and says so, rather
than spend the rounds left. In the TUI, `/goal <what done looks like>` does the same for the session you're in; Esc or
`/goal stop` ends it.

## Background commands

A long build, a test suite or a download needn't hold a run open: `run_in_background` starts the
command (behind the same approval as `bash`, in the sandbox when it's on) and the agent ends its
turn. When the command ends, its exit code and the end of its output wake the conversation; the
whole output stays in `~/.sedge/background/<id>/` for a week. It runs apart from the daemon, so
it keeps going when sedge stops, updates or restarts, and one that ended meanwhile is reported
when sedge is back. It's stopped, with everything it started, after its `timeout` (6 hours by
default).

## See what they're doing

`sedge dash` opens the dashboard full screen, and `/sedge` opens the same one inside the TUI.
Either way there's a tab for each of these:

| Tab      | Shows                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------- |
| `agents` | Each agent's purpose, what it handles, whether it's working, its queue.                                  |
| `inbox`  | The events that woke each agent, from where, and how the run went.                                       |
| `runs`   | Each finished run: how long it took, how it ended, its tool calls ([Logs and runs](./logs-and-runs.md)). |
| `outbox` | What each agent sent you, and whether it arrived.                                                        |
| `timers` | Follow-ups and schedules, by agent.                                                                      |
| `memory` | Each agent's `MEMORY.md` and the files beside it.                                                        |
| `logs`   | The daemon's log; `l` steps through levels.                                                              |

![sedge dash: the agents tab, with main and ci](./screenshots/dash-agents.svg)

← and → (or 1 to 7) switch tabs, `a` picks an agent, ↑ and ↓ select, Enter shows all of the
selected item, `r` refreshes (it also does every two seconds), and `q` closes.
`sedge dash inbox ci` and `/sedge inbox ci` open one tab for one agent.

![The inbox: what woke which agent, from where, and how it went](./screenshots/dash-inbox.svg)

![The outbox: what the agents sent, and whether it arrived](./screenshots/dash-outbox.svg)

Inside the TUI it's the same view, over the chat:

![/sedge inbox in the TUI](./screenshots/tui-sedge-inbox.svg) In the chat, the TUI's agent can read the same things for you (`inbox`, `outbox`,
`timers`), and change what an agent remembers if you ask.

## In the config

Agents live in `~/.sedge/config.json` (see [Configuration](./configuration.md)):

```json
{
    "agents": {
        "ci": {
            "purpose": "Watch the CI signal. Tell me only when main breaks, with the failing job.",
            "model": "anthropic/claude-haiku-5-5"
        }
    },
    "connections": {
        "github-ci": {
            "kind": "github-ci",
            "settings": { "repo": "me/app" },
            "secrets": ["token"],
            "agent": "ci"
        }
    }
}
```

`model` is optional: without it the agent uses the daemon's model. See
[Models](./configuration.md#models). So is `notifications`, for what the agent's notices pop up
(`"notifications": { "kinds": { "finished": false } }`); see
[Notifications](./notifications.md#per-agent).

## Per-agent settings

An agent can also have settings of its own, so a CI watcher can run on a cheap model with no
shell while a research agent thinks hard in a folder of its own. Each one left out falls back to
sedge's, and `main` always has sedge's:

```json
{
    "agents": {
        "ci": {
            "purpose": "Watch the CI signal. Tell me only when main breaks, with the failing job.",
            "model": "anthropic/claude-haiku-5-5",
            "thinking": "low",
            "triageModel": "openai/gpt-5-mini",
            "workspace": "~/work/ci",
            "permissions": { "bash": "deny", "signals": { "mcp": "deny" } },
            "limits": { "runsPerHour": 10, "dailyCost": 1, "subagents": 2 },
            "tools": { "deny": ["run_in_background", "set_goal"] },
            "mcp": { "allow": ["github"] }
        }
    }
}
```

- **`thinking`**: how hard its runs think (`off` to `max`). A level written on the run's model
  (`"model": "…:high"`, or a channel's) wins.
- **`triageModel`**: the cheap model that triages its signals and judges its goals.
- **`workspace`**: the folder its runs work in when they don't come from a terminal (its events,
  timers, messages posted from an app). Absolute or starting with `~`, made when missing. With the
  [sandbox](./sandbox.md) on, its runs may write there as they may in sedge's workspace; it can't be
  among sedge's own files.
- **`permissions`**: the same keys as [`permissions`](./security.md#the-permission-policy), key by
  key over sedge's, for its runs and its subagents'. Here `ci` may never run a command unwatched,
  and its signal-woken runs may not use MCP tools; everything else is as sedge's.
- **`limits`**: `runsPerHour` and `subagents` replace sedge's for it. `dailyTokens` and `dailyCost`
  are its own budget, on top of sedge's, which still caps the total. When its budget runs out,
  only its automated work waits (the other agents carry on), and sedge tells you once.
- **`tools`**: `allow` (only these) or `deny` (never these), by tool name. A tool it may not use
  isn't offered to its model, and is refused with the setting named if it's called anyway.
  `send_message`, `tell` and `tool_search` always stay: an unwatched run reaches you only with
  `send_message`, agents answer each other with `tell`, and `tool_search` is how deferred tools
  (MCP ones) are loaded, each through the same check. `allow` is for sedge's and pi's own tools;
  MCP tools go by `mcp`, though `deny` can name one.
- **`mcp`**: `allow` or `deny` MCP servers by their names in `mcp.json`; their tools are named
  `mcp__<server>__<tool>`.

They apply from the next run, without a restart. Ask the TUI to set them ("let ci use only the
github MCP server"): `create_agent` takes them, and the desktop app shows and edits them through
the same request (`SaveAgent`). A model must be one you're logged in to. The full list is in
[Agents' own settings](./configuration.md#agents-own-settings).
