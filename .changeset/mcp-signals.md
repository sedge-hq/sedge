---
'@sedge-hq/sedge': minor
---

MCP servers can wake sedge: the new `mcp` signal (in `@sedge-hq/local`) asks one of your MCP servers' tools or resources on a schedule and reports each new item in what it answers (a new issue, ticket or message), or the answer when it changes. Channels and signals you write reach your MCP servers by name with `kit.mcp`, over the daemon's own connections and sign-ins. In the desktop app the signal's form offers your servers and their tools; in the TUI, sedge's `mcp_servers` tool lists them.

In the desktop app, make an agent where you need one: New agent… in a channel's or signal's Handled by (it then handles it), or the + beside Agents in the sidebar. Connectors' explanations moved into an ⓘ beside its tabs, and Extensions lists what's installed at once and suggests the most downloaded pi packages.
