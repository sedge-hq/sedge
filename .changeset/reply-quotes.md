---
'@sedge-hq/kit': minor
'@sedge-hq/telegram': minor
'@sedge-hq/slack': minor
'@sedge-hq/sedge': patch
---

Reply to a message on Telegram, or in its thread on Slack, and sedge gets that message with yours,
so "what was this about?" says what "this" is: the whole message as it was sent, which agent sent
it, its files, and on Telegram the part you selected. A reply to a message written by a run woken by
outside content (an email, say) keeps that run's stricter approval rules.

If you use Telegram or Slack, install the new version of its package too: `sedge install telegram`
or `sedge install slack`. Channels made with the kit can do the same: return the ids of the messages
`deliver` sent, and pass `repliedTo` with a message.
