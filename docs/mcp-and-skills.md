---
title: Extensions, MCP and skills
description: Your pi extensions, MCP servers and skills, and which of them the daemon's runs get.
---

Three ways to give the agent more to work with, and where each one works:

|               | The TUI | The daemon's runs                              |
| ------------- | ------- | ---------------------------------------------- |
| pi extensions | Yes     | The ones you list: see [below](#pi-extensions) |
| MCP servers   | Yes     | Yes, from your global `mcp.json`               |
| Skills        | Yes     | Yes ([add skills](#add-skills))                |

## In the TUI

The TUI is pi, so extensions, MCP servers and skills work exactly as in pi: install packages with
`sedge pi install …`, manage MCP servers with `/mcp` or `sedge pi mcp …`, and settings with
`sedge pi config`. The desktop app installs packages in Connectors › Extensions: search for one, or
paste its `npm:` or `git:` address. npm isn't needed; sedge installs packages itself when it's not there.

## In the daemon's runs

Runs that happen without you (Telegram, signals, timers) get them too.

### MCP servers

The daemon reads the same global `mcp.json` as pi (`~/.pi/agent/mcp.json`), with the same format:

```json
{
    "mcpServers": {
        "github": {
            "command": "npx",
            "args": ["-y", "@modelcontextprotocol/server-github"],
            "env": { "GITHUB_TOKEN": "${GITHUB_TOKEN}" }
        },
        "docs": {
            "url": "https://example.com/mcp",
            "headers": { "Authorization": "Bearer ${DOCS_TOKEN}" }
        }
    }
}
```

- `${NAME}` and `$NAME` read the environment; a value starting with `!` is a shell command whose
  output is used (`"!op read op://vault/github/token"`).
- `"enabled": false` skips a server. `exposure` / `toolExposure` set to `"hidden"` hide tools.
- Tools are found on demand: the agent searches with `tool_search` and only then sees a tool's
  schema, so many servers cost nothing until used. Set `exposure` to `"direct"` for a server
  whose tools should be offered up front.
- In runs you're not watching, MCP calls ask for approval first, like shell commands (see
  [Security](./security.md)).
- Servers start with the daemon, and it connects them again whenever `mcp.json` or a sign-in
  changes: no restart.

Not yet in the daemon:

- **Project files** (`.pi/mcp.json` in a repository) are ignored, so a repository can't add tools
  to runs nobody watches.
- **Servers that use a `/login` provider's token** (`"auth"`) only work in the TUI for now.

Your servers can also **wake sedge**: the [`mcp` signal](./channels-and-signals.md#webhooks-files-and-commands)
asks a server's tool or resource on a schedule and reports what's new. Channels and signals you
write reach the servers the same way, by name, with `kit.mcp` (see [the kit](./kit.md)).

Servers that **sign in with OAuth** work in the daemon once you've signed in: **Sign in** on the
server in the desktop app's Connectors › MCP, or `/mcp login <server>` in a chat. The daemon picks
the sign-in up by itself, uses it, and refreshes it the way pi does, without the two ever refreshing
at once. If a sign-in expires, the server's status says so; sign in again the same way.

In the desktop app, **Sign in** opens your browser and finishes there, with no terminal. A server
whose sign-in takes only a Client ID Metadata Document instead of registering sedge (ElevenLabs
does this) is set up for that first, in its entry (`"oauth": {"clientRegistration": "cimd"}`). If a
sign-in or a connection fails, the card says why, with **Ask sedge to fix**, which starts a chat
about it. **Edit** on a card changes the server's entry in `mcp.json` (its address or command,
`env`, `headers`, `oauth`); its keys stay in the keychain.

### Add MCP servers

Ask sedge ("add the Linear MCP server"), in any chat or in the daemon's runs, and it adds one to
`mcp.json` after you've seen exactly what it runs and said yes (`add_mcp_server`):

- **An npm package** (`@modelcontextprotocol/server-github`): sedge runs it with its own Bun, so
  it needs no node or npm.
- **A program** on your computer, or **an address** (`https://mcp.linear.app/mcp`).

Its keys and tokens you type when you approve; they go to the OS keychain, and `mcp.json` only
holds `!sedge secret mcp:<server>:<key>`, which reads them back (and nothing else: `sedge secret`
hands out MCP servers' keys only). The daemon connects it straight away. The chat that added it reads it
again once its turn ends (in the desktop app by itself; in the terminal, `/reload`), so its `/mcp`
lists it, and Connectors › MCP shows it with **Sign in** when it needs one. Because `mcp.json` is pi's, pi uses the server too.
`remove_mcp_server` takes one out, with its keys.

### Skills

The daemon lists your skills the way pi does (from `~/.pi/agent/skills` and the folders pi reads)
in its system prompt, and the agent reads one with its `read` tool when a task calls for it.
Skills marked `disable-model-invocation` are left out. Every run reads them afresh: a skill you
add is there at the next one, in the TUI and the app's chats too.

### The skills sedge brings

Sedge has three skills of its own, which every chat and run gets beside yours (they're never
written into your skills folder, so pi on its own doesn't see them):

- **sedge-apps**: how to build [apps and dashboards](./apps.md).
- **ui-sdk**: [ui-sdk](https://ui-sdk.dev)'s own skill and its docs, for the version the app ships.
- **agent-browser**: [agent-browser](https://agent-browser.dev)'s, for the [browser](./browser.md).

They change only with sedge's version, so they always match what it ships.

### Reading the web

`web_fetch` reads a page as Markdown (headings, links, lists and code kept), or an API's JSON, in
chats, runs and subagents. It asks for Markdown first, so a site that serves its pages as Markdown
for agents sends them as they are; otherwise the HTML is turned into Markdown. What it brings back
is the page's words, which the agent reads as data.
In a run woken by outside content it asks first, as MCP tools do.

## Add skills

A skill is a folder with a `SKILL.md`: what it's for, then instructions, and sometimes scripts or
other files it uses. [skills.sh](https://skills.sh) lists thousands, each from its author's
GitHub repository.

![Connectors › Skills: no skills yet, and a search for pdf on skills.sh, each with its source and installs](./screenshots/desktop-skills.png)

- **In the app**: Connectors › Skills. Search skills.sh, or paste `owner/repo` or a GitHub link;
  Install… shows each skill's SKILL.md and files before anything is installed. Installed skills
  can be removed, and **Update all** installs them again where they changed.
- **In the TUI**: ask sedge ("find a skill for filling PDFs"); it searches (`find_skills`) and
  installs (`install_skill`) after you've read the SKILL.md and said yes. `/skills` lists yours.
- **The daemon's agent** can do the same, and asks you first.

Sources are written as skills.sh writes them: `owner/repo` for all of a repository's skills,
`owner/repo/skill` for one, `owner/repo@v1.2.0` for a version, or a GitHub URL
(`https://github.com/owner/repo/tree/main/skills/pdf`). Skills are found where skills.sh looks:
the repository's own `SKILL.md`, `skills/` (two levels deep), `.agents/skills`, `.claude/skills`
and the like, then anywhere.

No node, npm or git is needed: sedge downloads the repository from GitHub as one archive and
writes the skill into `~/.pi/agent/skills/<name>`, with a note of where it came from
(`.sedge-skill.json`) to update it. Searching sends only your words to skills.sh.

A skill is instructions the agent follows, and its scripts run with your rights when it uses
them: read one before you install it, as you would a script. Each skill keeps its author's
license.

## pi extensions

pi extensions (from `~/.pi/agent/extensions`, the packages you installed with `sedge pi install`,
or a project's `.pi/extensions`) all load in the TUI, as in pi: their tools, commands, shortcuts
and UI.

The daemon's runs load only the ones you list, in `~/.sedge/config.json`:

```json
"piExtensions": ["protected-paths", "npm:pi-weather"]
```

An extension's name is its file's (`protected-paths` for `protected-paths.ts` or
`protected-paths/index.ts`), or the package it came in, as `sedge pi list` shows it. Restart the
daemon after changing the list. A listed name that isn't installed is reported in the daemon's log
and left out.

### What works in the daemon

- **Its tools.** They join the agent's tools, behind the same [approvals](./security.md): a tool
  sedge doesn't know asks in runs you're not watching, like an MCP tool. A tool named like one of
  sedge's own (`bash`, `read`, `send_message`, …) is left out.
- **Its checks on tool calls** (`tool_call`). They see every call the agent makes, its own and
  sedge's, and can block one or change its arguments: a protected-paths or permission-gate
  extension guards the daemon too.
- **Its model providers.** A model from an extension's provider is available to the daemon, also as
  your default.
- **Starting and stopping** (`session_start`, `session_shutdown`), once each, with the daemon.

### What doesn't

Nobody is there to answer, so anything that needs a person is gone. A dialog answers no
(`confirm` is false, a choice is empty), so a check that asks before something risky blocks it.
Commands, shortcuts, flags and renderers don't load, and an extension that sends a message, starts
a session or switches the model gets an error. Its other events (on prompts, responses, compaction)
aren't sent yet.

### Things to know

- **One copy for every agent.** The daemon loads each listed extension once, and every agent's
  runs share it, also when they run at the same time.
- **Its memory doesn't survive a restart; the conversation does.** After a crash in the middle of
  one of its tools, the agent gets an "interrupted" result rather than running it again, since it
  can't know whether that's safe.
- **Your rights, unattended.** Its code runs inside the daemon with your permissions, outside the
  [sandbox](./sandbox.md), and its checks see every tool call and result. List only extensions you
  trust as much as sedge itself.
- **A repository's own extensions** (`.pi/extensions`) never load in the daemon.
