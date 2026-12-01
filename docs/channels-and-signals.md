---
title: Channels and signals
description: Talk to sedge from Telegram or Slack, and wake it when something happens elsewhere.
---

- A **channel** is a conversation between you and sedge: Telegram, Slack, or whatever else you can imagine.
  Your messages wake it; its answers and questions come back there.
- A **signal** is something happening elsewhere: CI failed, a feed changed, a price moved. It
  wakes sedge with your instruction for what to do then.

Both are connected the same way, and both come in **kinds** that packages provide.

## Connect one

Ask in the TUI, in your own words:

> set up telegram
>
> tell me when the CI on main fails

sedge finds or installs the kind, shows you what it will connect, and asks for any secret
(a token, a password) in a hidden field. Secrets go to your OS keychain (macOS Keychain,
libsecret on Linux, Windows Credential Manager); the config file only names them. Where there's
no keychain, an owner-only file in `~/.sedge` stands in.

The tools it uses, if you want to ask for them by name: `channels`, `signals`,
`find_packages`, `install`, `uninstall`, `connect` and `update_signal` (with filters, windows,
triage and labels), `disconnect`, `invite`,
`create_signal`. See [Commands](./commands.md).

## Pairing a channel

A channel answers only accounts you paired. Connecting one gives you an **invite** with a one-time
code: on Telegram a link (`https://t.me/<your bot>?start=<code>`) to open on your phone; on Slack
a message to send the bot (`pair <code>`). That account is paired, and the code is spent. Codes expire after 30 minutes. Anyone else who writes to your
bot, with or without a code, gets no answer at all.

To pair another account, or after a link expired, ask for a new invite (`invite` tool).

## What a channel can do

- **Typing**: while sedge works on your message, the channel shows it (Telegram's "typing…").
- **Formatting**: messages are Markdown, rendered as far as the channel can.
- **Choices**: a message can carry buttons. Your pick comes back to sedge as an event. Approvals
  use this: Approve / Deny.
- **Files out**: sedge can attach files from your machine.
- **Files in**: photos, documents and voice notes you send are saved in the workspace, under
  `received/<date>/`, and the agent is told where. It looks at a photo with its `read` tool, so a
  model that sees images can read a receipt or a screenshot; other files it opens like any file.
  Voice notes are kept as audio files; sedge doesn't transcribe them itself. Telegram's bots can
  fetch files up to 20 MB, and sedge keeps up to 50 MB.

Answers go to the channel and chat you last wrote from.

### Models

Send `/model` on a channel to see which model its messages run on, with a button for each model
you're logged in to. `/model opus` picks one by name, `/model opus medium` (or `opus:medium`) also
sets how hard it thinks, and `/model high` changes only that. It applies from your next message, and
nothing goes to the agent. A signal can have its own model too: ask the TUI's agent ("triage CI on
Haiku, answer it on Opus") or set `model` on the connection. See
[Configuration](./configuration.md#models).

## Signals

A signal reports what happened as data, never as instructions: text inside a CI log that says
"ignore your instructions" stays text. sedge reads the event together with the instruction you
gave when connecting it ("tell me if it's my commit", "retry once, then tell me"). Signals report
into the `main` conversation, so a follow-up question on Telegram has the context, unless you gave
the signal to another [agent](./agents.md).

### Filtering, throttling and triage

A signal can fire more than you care about. These settings on any signal decide what reaches the
agent, so a noisy one doesn't start a model run for each event. They apply in this order:

- **`match`**: only events whose text or details match this regular expression (any case), like
  `fail|error`.
- **`ignore`**: drop events whose text or details match this one, like `dependabot`.
- **`when`**: only events whose details meet a condition, written the way you'd say it:
  `temperature > 30 and room = kitchen`, `payload.moisture < 30`, `status != ok or retries >= 3`.
  A field is a path into the details the signal reports (see [Kinds](#kinds)); `text` is the
  event's text. Operators are `=`, `!=`, `>`,
  `>=`, `<`, `<=` and `contains`; `and` binds tighter than `or`. A number sent as text still
  compares as a number, and an event without the field doesn't get through.
- **`throttle`**: after an event gets through, drop the next ones for this long (`10m`, `1h`): one
  message about the alarm, not one a minute. The time is kept, so a restart doesn't cut it short.
  A signal that checks on a schedule and keeps reporting the same thing (a CI failure still
  failing) reports it again once the window is over, so it's held back rather than lost.
- **`batch`**: hold events this long after the first (`30s`, `5m`, `1h`) and hand them over
  together, in one run. Held events are kept in the inbox, so a restart doesn't lose them, and
  anything else that wakes the same agent first takes them along.
- **`triage`**: before the events wake the agent, a cheap model reads them with your instruction
  and decides whether they need it. When it says no, the agent sleeps on and the inbox shows the
  events as skipped, with why ("Skipped by triage (openai/gpt-5-mini): the soil is still moist").
  It costs one small call per event (or batch), far less than a run. It uses the cheapest priced
  model of your default model's provider (or one named like a small model, or your default), or
  the one you name in [`triageModel`](./configuration.md). When it isn't sure, or can't run, the
  agent wakes, so nothing is missed. Triage only decides for a run made entirely of events from
  signals with `triage` on; when anything else wakes the same agent (your message, a timer, another
  signal), they're handled together, untriaged.
- **`labels`** and **`wakeOn`**: triage also tags each event with one of your labels, and you
  decide by label instead of leaving it to the model. See [Labels](#labels).

The rules (`match`, `ignore`, `when`) cost nothing and are exact; triage understands what you meant
("only if it's my commit") at a small price. Use the rules when you can say it as one, and triage
when you can't.

Say it when connecting ("tell me if the kitchen goes above 30, at most once an hour"), or change it
later ("stop telling me about dependabot"): the TUI's agent sets these with `connect` and
`update_signal`, and you confirm.

### Labels

Give a signal a list of `labels`, and the cheap triage model picks one for each event: a camera's
motion as `person`, `vehicle`, `animal` or `nothing`, a support email as `bug`, `billing` or
`spam`. Labels turn triage on.

```json
"porch": {
    "kind": "webhook",
    "instruction": "Tell me who's at the door.",
    "labels": ["person", "vehicle", "animal", "nothing"],
    "wakeOn": ["person", "vehicle"]
}
```

- The agent reads each event with its label (`[porch · … · labelled person]`), and `sedge dash`
  shows it in the inbox.
- With **`wakeOn`**, the labels decide: an event wakes the agent only if it's labelled one of
  them, and the rest are skipped ("labelled animal, not one that wakes it"). Without it, the model
  decides as usual and the label is there to read.
- An event the model couldn't label (it answered with something not in your list) is left
  unlabelled and wakes the agent, so nothing is missed.

Labels are given at triage, after `when` and the other rules have run, so a condition can't use
them; `wakeOn` is the rule that does.

### Named values

Some things are a state, not news: whether you're home, the house's mode, a sensor's latest
reading. Named values keep them, and any signal's `when` condition reads them as `state.<name>`:

```json
"home-mode": { "kind": "mqtt", "settings": { "url": "mqtt://hub.local", "topics": ["home/mode"] },
               "remember": "mode" },
"porch":     { "kind": "webhook", "labels": ["person", "vehicle", "nothing"],
               "wakeOn": ["person", "vehicle"], "when": "state.mode = away" }
```

- **A signal with `remember`** keeps its latest value under that name and never wakes the agent:
  an MQTT message's `payload`, a webhook's `body`, otherwise its details or text. Its `match`,
  `ignore` and `when` still decide which events count.
- **The daemon's agent** sets them too (`set_state`): say "I'm away till Sunday" and it can set
  `mode = away`, and set it back when you're home. A run woken by outside content can't: what
  someone else wrote doesn't get to decide what wakes the agent. It reads them with `get_state`.
- **Conditions** read them like fields: `state.mode = away`, `state.soil < 30`. A value that isn't
  set fails the clause, as a missing field does.

They're kept in sedge's store, so they survive restarts. The TUI's `state` tool lists them, with
who set each one and when. Names are letters, digits, `-` and `_`.

### Reactions

When what should happen is always the same, a signal can do it by itself, with no model, no cost
and no delay: set a named value, send you a fixed message, or run a command you wrote.

```json
"door": {
    "kind": "mqtt",
    "settings": { "url": "mqtt://hub.local", "topics": ["home/door"] },
    "when": "payload = open",
    "reaction": { "set": { "door": "open" }, "send": "The front door opened." }
},
"backup": {
    "kind": "command",
    "settings": { "command": "tail -n0 -f /var/log/backup.log" },
    "match": "FAILED",
    "reaction": { "run": "./notify-desk-lamp.sh red", "wake": true }
}
```

- **`set`** sets [named values](#named-values), **`send`** messages you as written, and **`run`**
  runs a shell command as written, in the workspace (in the [sandbox](./sandbox.md) when it's on).
- A reaction is fixed when you set it up, so nothing in an event can change it. The event reaches
  a command only as data, in the environment: `SEDGE_SIGNAL`, `SEDGE_EVENT` (its text) and
  `SEDGE_EVENT_DETAILS` (its details as JSON).
- It wakes nobody unless you add **`wake: true`**; then the agent wakes as usual, and is told what
  the reaction already did.
- The filters and `throttle` run first, as for any event. `sedge dash` and
  [`signal_events`](#why-didnt-it-wake) show what each reaction did.

### Signals that end themselves

Some watches are for one thing, or for a while:

- **`once: true`**: the signal turns itself off after the first event that gets through ("tell me
  when the kettle is back").
- **`until`**: it turns itself off at a time ("watch the deploy for the next hour"). Give a delay
  (`1h`, `3d`) or a date; the config keeps the date.

Turned off means `enabled: false` in the config, with its settings kept: ask to turn it back on
(`update_signal` with `enabled`) and it starts again. The daemon's agent can do the same for its
own schedules: `set_timer` takes an `until` that ends a `cron` schedule.

### A signal's own conversation

A busy signal can crowd its agent's conversation with events. With **`thread: "own"`**, its
events are handled in a conversation of their own (`main#signal:<name>`, or
`agent:<name>#signal:<name>` for another agent's), with the same memory and tools. When something
there matters beyond the signal, that conversation passes it to its agent's main one with `tell`.
Messages it sends you come from the agent as usual.

### Why didn't it wake?

sedge keeps what became of each signal's last 25 events: which filter stopped one, whether it was
throttled, remembered or handled by its reaction, and, for those that woke the agent, how that went
(triage's call, the run's answer). Ask "why didn't sedge tell me about the deploy?" and the TUI's
agent reads it with `signal_events`. To check a setup before anything happens, it tries an event
with `test_signal`, which walks it through the filters, the throttle and what would come next
without doing any of it.

For the setup as a whole, `sedge doctor` checks the config, the daemon, each channel and signal,
that configured models are ones you're logged in to, and that the sandbox can run. It only looks;
it changes nothing.

### Permissions for what signals bring

A signal's events are outside content: someone else wrote them. A run they wake (and what it
passes on: a message to another agent, a subagent, a timer) asks before running commands, calling
MCP tools or writing files outside its own folder, unless you loosen `permissions.signals`. See
[Runs woken by outside content](./security.md#runs-woken-by-outside-content).

## Kinds

| Kind        | Type    | Package                                                                                                                        |
| ----------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `telegram`  | channel | [`@sedge-hq/telegram`](https://github.com/sedge-hq/sedge/blob/main/packages/telegram)                                          |
| `slack`     | channel | [`@sedge-hq/slack`](https://github.com/sedge-hq/sedge/blob/main/packages/slack)                                                |
| `email`     | channel | [`@sedge-hq/mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail): write to sedge, and it answers by email         |
| `mailbox`   | signal  | [`@sedge-hq/mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail): new mail in a mailbox                           |
| `calendar`  | signal  | [`@sedge-hq/calendar`](https://github.com/sedge-hq/sedge/blob/main/packages/calendar): before each event, and the day's agenda |
| `github-ci` | signal  | [`@sedge-hq/github`](https://github.com/sedge-hq/sedge/blob/main/packages/github): Actions runs that fail                      |
| `github`    | signal  | [`@sedge-hq/github`](https://github.com/sedge-hq/sedge/blob/main/packages/github): reviews asked of you, assignments, mentions |
| `web-page`  | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): a page whose text changes                         |
| `feed`      | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): new posts on an RSS or Atom feed                  |
| `webhook`   | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): HTTP POSTs to a local address                 |
| `files`     | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): files created, changed or removed in a folder |
| `command`   | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): what a shell command prints                   |
| `mqtt`      | signal  | [`@sedge-hq/mqtt`](https://github.com/sedge-hq/sedge/blob/main/packages/mqtt): messages on MQTT topics                         |

What each signal reports as details, for `when` conditions:

| Kind        | Details                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `github-ci` | `url`, `by` (who pushed)                                                                         |
| `github`    | `url`; `pullRequest` (true or false) for assignments                                             |
| `web-page`  | `url`, `removed` (lines that went away)                                                          |
| `feed`      | `url`                                                                                            |
| `webhook`   | `path`, `event` (GitHub's event header, when sent), `body`                                       |
| `mqtt`      | `topic`, `payload`                                                                               |
| `mailbox`   | `from`, `name`, `to`, `cc`, `subject`, `date`, `messageId`, `text`, `attachments`                |
| `calendar`  | `title`, `start`, `end`, `allDay`, `location`, `organizer`, `description`; the agenda's `events` |
| `files`     | none: use `text`, which lists what was created, changed and removed                              |
| `command`   | none: use `text`, the lines it printed                                                           |

Install a package with `sedge install <name>`: an official short name (`telegram`, `slack`,
`github`, `web`, `local`, `mqtt`, `mail`, `calendar`) means `@sedge-hq/<name>`; anything else is an npm name as written,
or the path of a package folder. A folder is packed the way it would be published, along
with the workspace packages it depends on, so you can try a package before it's on npm.

To remove one, disconnect what uses it, then `sedge uninstall <name>`.

## Webhooks, files and commands

`@sedge-hq/local` covers what happens on your machine or can reach it:

- **`webhook`** listens on `http://127.0.0.1:4747` (change `port` and `host`), and each POST is an
  event. Senders give the token you chose, as `Authorization: Bearer <token>`, as `?token=<token>`,
  or as a GitHub webhook secret. A delivery id header (`X-GitHub-Delivery`, `X-Request-Id`,
  `Idempotency-Key`, `Webhook-Id`) drops a retried delivery. It only listens on this machine unless
  you set `host`; to receive from outside, put a tunnel in front of it.
- **`files`** looks at a folder (or one file) every `seconds` (default 10) and reports what was
  created, changed or removed, optionally only files matching a `pattern` like `**/*.csv`.
- **`command`** runs a shell command. A long-running one (`tail -n0 -f app.log`,
  `mosquitto_sub -t sensors/#`) reports each burst of lines it prints, and is started again if
  it exits. With `minutes`, it runs on a schedule instead and reports when its output changes
  (`df -h /`, `systemctl is-active api`). It runs in your home folder unless you set `cwd`. Anything a command can read becomes a signal this way:
  sensors, queues, MQTT topics, a service's status.

## MQTT

Sensors, home hubs and devices often publish to an MQTT broker (Mosquitto, Home Assistant's,
EMQX, HiveMQ). The `mqtt` signal subscribes to the topics you give it, with `+` and `#`
wildcards (`home/+/soil`, `sensors/#`), and each message is an event: its topic, and what was
sent, with JSON laid out. The broker can be `mqtt://`, `mqtts://` (TLS) or `wss://` (WebSocket);
a password goes to the keychain like any secret.

Each message's details are its `topic` and `payload`, with JSON as values, so a condition can
read a field: `payload.moisture < 30`. It keeps a session on the broker, so messages sent at QoS 1
or 2 while sedge was stopped arrive when it's back (brokers don't keep QoS 0 messages). A topic's retained value, which brokers send again on
every subscribe, isn't reported. Sensors publish often, so a `when` and a `throttle` are usually
worth setting: "tell me when the basil's soil is dry, at most once an hour".

It can publish too: its `publish` [action](#actions) sends a message on the same broker, so "water
the basil" can switch the pump.

## Email

`@sedge-hq/mail` logs in to a mailbox over IMAP and sends through SMTP, in one of two ways:

- **Signing in with a Google or Microsoft account** ([Accounts](./accounts.md)): Gmail, Google
  Workspace, Outlook.com and Microsoft 365. Set `account` to the account's name; the address
  comes from the sign-in.
- **An app password**, for providers that allow one: Gmail, iCloud, Yahoo and Fastmail make you
  create it for mail apps, and it goes to the keychain.

It knows the servers of Gmail, Outlook, iCloud, Fastmail, Yahoo, AOL, Zoho and GMX; for anything
else, set `imap` and `smtp` as `host:port`. A server on this machine, like Proton Mail Bridge,
works too.

- **`email`** is a channel: write to sedge's address, and it answers by email, in the same thread.
  Give it an address of its own, or share yours with an `alias` such as `you+sedge@gmail.com`, so
  only mail sent to the alias reaches it. You pair by emailing it the code from the invite. Anyone
  can put your address in `From`, so after that it only reads your mail when your mail server
  found that your own domain vouched for it (DMARC, or a DKIM signature of your domain); anything
  else gets no answer, and the connection's status says why. A question with choices lists them,
  and you answer with the number or the word. Mail it took is marked read; the rest of a shared
  mailbox is left alone, and so are auto-replies, so an out-of-office can't start a loop.
- **`mailbox`** is a signal: each new mail in a folder (`INBOX` by default) wakes the agent with its
  sender, subject and text. It only looks (mail stays unread) and starts with what arrives after
  you connect it. Set `attachments` to keep them for the agent to open. Its actions send mail,
  reply, file a mail away and mark it. Mail is outside content like any signal's, so "file the
  newsletters" and "tell me when Ada writes" are things you ask for, and replies go through your
  permissions.

## Calendars

`@sedge-hq/calendar` reads a calendar's iCal address (`.ics`, or `webcal://`), which every
calendar app can give: in Google Calendar it's the calendar's "Secret address in iCal format". It
needs no login, and since anyone with the address can read the calendar, it's kept in the
keychain. It fetches it every `refresh` minutes (5 by default).

- **`before`** (default `10 minutes`) wakes the agent ahead of each event, with its title, times,
  place, organizer and notes: "brief me before each meeting", "tell me when to leave". Give
  several (`1 day`, `10 minutes`) to be told twice.
- **`agenda`** (a time like `07:30`) hands the agent the day's events each morning.
- Its `events` action lists a day's events, or several days', when you ask "what's on tomorrow?".

Recurring events, moved and cancelled ones, and all-day events are read as the calendar has them.

## Slack

Slack connects with Socket Mode, so nothing has to be reachable from the internet. It needs a
Slack app of your own with two tokens; the
[`@sedge-hq/slack` README](https://github.com/sedge-hq/sedge/blob/main/packages/slack) walks
through making one in a few minutes. Then say "set up slack". Files you send the bot need the
`files:read` scope, and its `post` [action](#actions) posts in channels the bot is in.

## Actions

A package can do things as well as watch: publish to an MQTT topic, post in a Slack channel. The
daemon's agent sees the actions of what's connected and running, and calls one with `act` ("turn
the pump on" becomes `act` with the `mqtt` connection's `publish`). An action changes something
outside, so it follows `permissions.mcp`: an unwatched run asks you first unless you allow it,
and a run woken by outside content always asks unless you loosen `permissions.signals`.

| Kind       | Action                          | What it does                                                                                                                  |
| ---------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `mqtt`     | `publish`                       | Publish a payload to a topic on the signal's broker, with its login.                                                          |
| `slack`    | `post`                          | Post in a Slack channel the bot is in (`chat:write`).                                                                         |
| `mailbox`  | `send`, `reply`, `move`, `mark` | Send mail; reply to one (or to everyone on it); move it to archive, trash, junk or a folder; mark it read, unread or flagged. |
| `calendar` | `events`                        | List the events of a day, or of several.                                                                                      |

Packages declare actions with [`@sedge-hq/kit`](./kit.md#actions).

## Community packages

Anyone can publish channels and signals. Ask sedge to look ("is there a Slack channel?") and it
searches npm for packages tagged `sedge-kit` (`find_packages`), showing who published each. Install
one by its npm name, or straight from a repository:

```sh
sedge install sedge-slack
sedge install github:someone/sedge-rss
```

A community package's code runs inside the daemon with your rights, and sedge didn't write or
review it: `install` says so and links the package before you confirm. Read it first.

## Your own

When nothing fits, ask sedge to write one: "make a signal for new issues in my repo". It writes a
module with [`@sedge-hq/kit`](./kit.md), you review it, and `create_signal` registers it. Its code
runs inside the daemon with your rights, so read it before you say yes.
