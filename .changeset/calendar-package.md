---
'@sedge-hq/calendar': minor
---

New package with a `calendar` signal: it reads a calendar's iCal address and wakes sedge a while
before each event (10 minutes by default), and each morning with the day's agenda if you set a
time. Its `events` action lists a day's events. Recurring, moved and cancelled events are read as
the calendar has them.
