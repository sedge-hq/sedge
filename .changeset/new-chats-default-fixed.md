---
'@sedge-hq/sedge': patch
---

The app's default model for new chats now works in the installed app: it showed "pi's own pick" and
changing it did nothing, because the app isn't allowed into pi's folder. The daemon reads and
changes it now. It sits under Settings → Models, right below sedge's default model; when the two
differ the app says so, and **Use sedge's** makes them match. Settings also shows what failed when a
change doesn't go through, instead of nothing.
