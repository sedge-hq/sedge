---
'@sedge-hq/sedge': minor
---

When you approve something an agent asked to set up (an app, a workflow, an agent, a package, a signal, an MCP server), sedge makes it itself and tells the agent how it went, instead of waiting for the agent to send the whole call again. What runs is exactly what you read, and a big call, such as an app's page, isn't written out twice. A page that can't work (controls with no script behind them, a call `sedge` doesn't have, something loaded from the network) goes back to the agent with what to fix before you're asked.

In the desktop app, the Ask sedge panel beside an app, a dashboard or a workflow can be made wider or narrower by dragging its left edge, and keeps its width; it opens with examples to start from. Corners and colours across the app come from one set of values, and an app's lost connection to sedge says so and clears when it's back. A workflow's Share and Remove are under More.

Dashboards get backgrounds: one of sedge's colours or gradients, a colour or a linear, radial or conic gradient of your own (with a picker and an eyedropper), or a picture of yours, with a grid, dots or lines over it, in light and dark (Background… in a dashboard's menu; sedge can set the fill and pattern). Apps and dashboards have a reload button, and an open app's page now loads again whenever it's saved, not only when its entry changes. Apps and dashboards in the sidebar have a context menu (rename in place, put on a dashboard, background, ask sedge, reload, remove), and so do agents: their settings, activity and memory, and removing an agent, which the desktop app couldn't do before.
