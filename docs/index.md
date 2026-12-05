---
title: Introduction
description: An always-on, event-driven agent that lives on your machine.
---

sedge is an agent that keeps working after you close the terminal. You talk to it in a TUI on
your computer, or from your phone on Telegram or Slack. It's event-driven: it wakes when something happens (a message, a
timer, your CI failing), does the work, tells you what matters, and goes back to sleep.

![How sedge works: events go into the inbox, a durable run handles them, and what it says leaves through the outbox](./architecture-light.svg#gh-light-mode-only)
![How sedge works: events go into the inbox, a durable run handles them, and what it says leaves through the outbox](./architecture-dark.svg#gh-dark-mode-only)

It has two halves, and a desktop app that shows both in one window ([Desktop app](./desktop.md)):

- **The TUI** (`sedge`): a coding agent in your terminal, built on
  [pi](https://github.com/earendil-works/pi). Everything pi does works here, plus tools to set
  sedge up.
- **The daemon** (`sedge start`): runs in the background. It holds an inbox of events, fires
  timers, keeps memory, asks before risky actions, and sends you messages. Its conversations are
  durable: a run cut short by a restart picks up where it stopped.

## Why use it

A coding agent in a terminal stops when you stop. Most of what needs you happens while you're
doing something else: CI goes red after you've left, someone asks for your review, the release
you were waiting on comes out. sedge is the coding agent that's still there.

- **It notices things for you.** Tell it to watch CI on `main`, your GitHub reviews and
  mentions, your inbox and calendar, a page, a price or a feed, a webhook, a folder, a log, a NAS, your
  phone coming home or an MQTT sensor. When something
  happens it wakes and can dig in before it writes, so the message you get can say what broke,
  not just that something did.
- **It stays quiet otherwise.** Conditions ("above 30 °C"), throttles ("at most once an hour")
  and an optional cheap triage model keep routine events from waking it, so you hear about what
  matters and pay for runs that need doing. What's always the same ("when the door opens, set
  door = open") it does by itself, with no model, and it can tell you why something didn't wake it.
- **You decide the steps in between.** Draw a [workflow](./workflows.md): filter an event, let a
  model decide how urgent it is, ask an agent, call an MCP tool, ask you yes or no, tell you, each
  answer a path of its own. Or let a model answer for you, and the whole thing runs by itself.
- **It acts, not only watches.** Packages give it actions (publish to an MQTT topic, post in a
  Slack channel, reply to an email), and you can send it photos, files and voice notes from your phone.
- **You can hand it work and walk away.** Ask from your phone to fix the failing test, or say
  "check on the deploy at 6". It works in your repositories with your tools, and asks before
  running a command or an MCP tool you haven't allowed: or have a judge model decide what's safe
  (auto), or let it run everything (YOLO). See [Security](./security.md#ask-auto-or-yolo).
- **It remembers.** What you told it last week, how your projects are laid out, what you prefer.
  It keeps its own notes and tidies them every night.
- **It doesn't drop work.** A run cut short by a crash, an update or a restart picks up where it
  stopped, and an event that arrives twice is answered once.
- **It splits the work.** Give it agents with jobs of their own (one for CI, one for a Slack
  workspace), each with its own conversation and memory, passing work between them. For a job
  with many parts, an agent starts subagents that work in parallel and report back.
- **It stays within bounds.** Optional limits cap runs per hour, tokens and money per day, and
  subagents at once. An optional OS sandbox keeps its commands to the folders you allow and away
  from your credentials. See [Limits and costs](./limits.md) and [Sandbox](./sandbox.md).
- **It thinks with what you choose.** Your Claude, ChatGPT, Gemini or GitHub Copilot account, a key
  for one of about forty providers, a server of your own (Azure, Ollama, LM Studio, llama.cpp), or a
  model that runs on your computer, free and offline. See [Models](./models.md).
- **It's yours.** It runs on your machine, with your model logins, MCP servers and skills (add
  more from [skills.sh](./mcp-and-skills.md#add-skills), no node needed). Your MCP servers can
  wake it too. There is no sedge server, and it sends no telemetry.

[Use cases](./use-cases.md) has more, from watering plants to catching a spike in errors.

## Use it

[Getting started](./getting-started.md) · [Models](./models.md) · [Use cases](./use-cases.md) · [Channels and signals](./channels-and-signals.md) ·
[Agents](./agents.md) · [Workflows](./workflows.md) · [Memory](./memory.md) · [Extensions, MCP and skills](./mcp-and-skills.md)

## Understand it

[How it works](./how-it-works.md) · [Logs and runs](./logs-and-runs.md) ·
[Limits and costs](./limits.md) · [Security](./security.md) · [Sandbox](./sandbox.md)

## Look things up

[Commands](./commands.md) · [Configuration](./configuration.md)

## Build on it

[The kit](./kit.md) · [Development](./development.md)
