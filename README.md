<p align="center"><img src="docs/logo.png" width="96" alt="sedge logo"></p>

<h1 align="center">sedge</h1>

<p align="center">An always-on assistant for your computer, built on <a href="https://github.com/earendil-works/pi">pi</a>.</p>

<p align="center">
  <a href="https://github.com/sedge-hq/sedge/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/sedge-hq/sedge/ci.yml?branch=main&label=ci"></a>
  <a href="https://www.npmjs.com/package/@sedge-hq/sedge"><img alt="npm" src="https://img.shields.io/npm/v/@sedge-hq/sedge?label=npm"></a>
  <a href="https://github.com/sedge-hq/sedge/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/sedge-hq/sedge?label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/sedge-hq/sedge"></a>
</p>

Ask sedge to build a habit tracker, watch a website or send a daily briefing. It can run a
[model on your computer](docs/models.md#run-a-model-on-your-own-computer) or use your cloud
provider. Keep working in chat while background tasks run, and choose when to review changes.

**Download the desktop app** for [macOS](https://sedge.sh/download/macos),
[Windows](https://sedge.sh/download/windows) or [Linux](https://sedge.sh/download/linux).
It includes its runtime. See the [install guide](docs/desktop.md#install) and
[walk through your first chat](docs/getting-started.md#your-first-chat).

![Choose an app or dashboard to make in sedge](docs/screenshots/desktop-gallery.png)

## In the terminal

```sh
curl -fsSL sedge.sh | sh      # or: npm i -g @sedge-hq/sedge
```

```sh
sedge                  # the TUI
sedge -p "…"           # one reply, then exit
sedge dash             # what the agents are doing: inbox, runs, outbox, timers, memory, logs
sedge start --service  # keep the daemon running across logins
sedge stop
sedge update
sedge pi …             # the agent's own commands (packages, mcp, config, …)
```

The first time you open `sedge`, press Enter to [choose a model and permissions](docs/getting-started.md#first-run).
Type `/sedge setup` to return or `/sedge starters` for ideas you can edit before sending.
The standalone installer includes the tools for file and text search.

To reach sedge from your phone, ask it to set up Telegram. It asks for the bot token in a
hidden field, keeps it in your keychain, and gives you a link that pairs your account.

**Channels** are how you and sedge talk (Telegram, Slack, WhatsApp, Discord, ntfy push notifications, email). **Signals** wake it when something happens
elsewhere (CI, GitHub, new mail, your calendar, a page or feed, a webhook, a folder, a command's output, an MQTT topic), and
you say what it should do then: "tell me when my CI fails". Conditions, throttles and an optional
cheap triage model keep a noisy signal from waking it for nothing; a fixed reaction can handle
an event with no model at all, and a signal can end itself ("tell me once", "for the next hour").
Packages can act too (publish to MQTT, post to Slack, reply to mail), and you can send it photos and files. Both come as packages
(`sedge install telegram`), and sedge can write a signal for anything else
([`@sedge-hq/kit`](packages/kit)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.svg">
  <img src="docs/architecture-light.svg" alt="How sedge works: channels, signals, timers, the terminal and other agents put events into the inbox, which drops repeats, batches, triages and keeps to your limits; durable runs, many at once, work with memory, skills, MCP servers, tools (optionally sandboxed), approvals and subagents; what they send leaves through the outbox to you, and your reply comes back as an event." width="100%">
</picture>

Behind the TUI, a daemon keeps working after you close the terminal: an inbox of events, timers
it sets itself, memory, approvals you answer from your phone, subagents that split up work, and
updates. Optional limits cap what it spends, and an optional OS sandbox confines its commands. Its conversations are
durable ([pi-durable](https://github.com/earendil-works/pi/tree/main/packages/durable)): a run a
restart cuts short picks up where it stopped. The agent is [pi](https://github.com/earendil-works/pi),
bundled; your logins are in `~/.pi/agent`.

It thinks with the model you choose: sign in to Claude, ChatGPT, Gemini, GitHub Copilot and about
forty others, add a server that speaks OpenAI's API (your company's, Azure, Ollama, LM Studio,
llama.cpp), or download a model that suits your computer and runs on it, free and offline
([Models](docs/models.md)). The [desktop app](docs/desktop.md) has all of it in a window, with your
chats and its pages in tabs.

**[Read the docs](docs/index.md)**: getting started, models, use cases, channels and signals, agents,
workflows, memory, extensions, MCP and skills, how it works, logs and runs, limits and costs, security, the
sandbox, commands, configuration, writing your own, and development.

## Prior art

- [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents),
  from Claude: the pattern sedge follows. An event inbox, short runs that survive restarts,
  timers, memory, approvals and an outbox.
- [The components of agent memory](https://www.anthropic.com/research/components-of-agent-memory),
  from Anthropic: how sedge's memory is laid out, and the nightly review.
- [Pine](https://github.com/pmndre/pine), a reactive harness for agents: another agent that runs
  in the background and wakes when something happens.

## Develop

```sh
bun install
bun run sedge   # from source, against ./.sedge-dev
bun run check   # lint, format, typecheck
bun run test
bun run e2e:telegram   # the whole Telegram path, against a fake Bot API
```

Releases go out through changesets: `bun run changeset`, merge the release PR.

MIT
