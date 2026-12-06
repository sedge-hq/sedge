---
'@sedge-hq/sedge': minor
---

Sedge builds apps: ask for a board, a form, a table or a tile and it makes one, built with ui-sdk in sedge's look (light and dark) or a look of its own, shown in the desktop app in a tab or as a tile on dashboards you lay out on a grid of square cells. Apps keep records, read sources (a signal's events, MCP tools polled as often as you set, workflow runs, named values), and are signals and channels of their own: your changes can start workflows, and sedge and workflows write into them. A new workflow step puts records into an app, or waits until they're done, by you or by agents. Sedge can read and use an app you have open through ui-sdk's agent bridge.

Sedge also has a browser of its own (agent-browser, shipped with it): it browses, fills forms and takes screenshots, and the desktop app's Browser page shows it live for you to watch or take over. It reads web pages as Markdown (`web_fetch`), sets up MCP servers with their keys in the keychain (`add_mcp_server`; npm packages run with sedge's own Bun, no node needed), and brings its skills for apps, ui-sdk and the browser.
