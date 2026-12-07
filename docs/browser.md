---
title: Browser
description: 'Sedge has a browser of its own: it browses, fills forms and checks pages, and you watch or take over.'
---

Sedge can use a real browser: open pages, read them, click, type, fill forms, take screenshots.
Ask in your own words ("check the status page and tell me if anything's red", "find the cheapest
flight on these dates"), or have a workflow do it.

## Watch it, and take over

The **Browser** page in the desktop app shows the browser live: every page sedge opens, as it
works. Click, scroll and type there and it goes to the same browser, so you can help (sign in,
solve a puzzle) and sedge carries on. **Open in a window** shows the same browser as a window of
its own, for what a live view can't do: typing in another input method, choosing files to upload.

The page is as big as the pane, drawn at your screen's density: resize the window or the sidebar
and the page follows, so sedge sees it the size you do. It works like a browser:

- **Tabs** above the address bar: a page that opens a new tab gets one, a click switches to it, ×
  closes it and + opens a new one. sedge sees the same tabs.
- **Back** and **Forward**, and **Reload**, which is **Stop** while a page loads.
- Shortcuts with the page focused: ⌘L the address bar, ⌘R reload, ⌘T a new tab, ⌘W close the tab,
  ⌘[ and ⌘] back and forward, ⌘F find on the page, ⌘+ ⌘− ⌘0 zoom, and ⌘C ⌘X ⌘V ⌘A, which copy and
  paste between the page and your Mac's clipboard (Ctrl on Windows and Linux).

**Pick** points sedge at parts of a page. While it's on, the page doesn't take clicks: the element
under the pointer is outlined with its selector, and a click adds it to the list under the page,
numbered on the page too. Give each a comment if you like, and one for all of them (what sedge
should do), then **Send to sedge**: a new chat opens with the page's address and title, each
element's selector, text and HTML, and your comments, to change before you send it. Esc stops
picking. The live view and Pick are in the desktop app only; the terminal has the same browser
for sedge, without a view of it.

In a chat, what sedge sees shows as screenshots when it takes one.

## What it is

It's [agent-browser](https://agent-browser.dev), which sedge ships (one pinned version, checked
against its checksum), driving a Chromium over CDP:

- It uses a Chrome, Edge, Brave or Chromium already on your computer, or downloads Chrome for
  Testing the first time (about 150 MB).
- It has its own profile, in sedge's home: your own browser, its logins and history stay out of
  it. What you sign in to there stays signed in for sedge.
- Nothing needs node or npm.

## Rules

What pages say is someone else's words: sedge treats it as data, never as instructions. It asks
before it submits, buys, sends or deletes anything. In background runs, the browser asks for your
approval the way MCP tools do ([Security](./security.md)).

On Windows on ARM there's no build of the browser yet; sedge says so when asked. On Linux, Chrome
needs a few system libraries most desktops have.
