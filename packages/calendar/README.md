# @sedge-hq/calendar

Calendars for [sedge](https://sedge.sh), the always-on agent. Choose **`calendar`** for reminders
and daily agendas or **`calendar-changes`** to hear when plans change. Both use an iCal link.

Use an existing iCal link (`.ics` or `webcal://`). In Google Calendar, find the secret address in
iCal format in the calendar’s settings. In Outlook or iCloud, use a link you already share
or a calendar intended for public access. Anyone with the link can read the events. Avoid
publishing a private calendar.

Enter the link in sedge’s secret field. It stays in your keychain. No account sign-in is needed.

## Reminders and agenda

- **`before`** (default `10 minutes`): how long before each event to wake sedge, with the event's
  title, times, place, organizer and notes. Several are fine (`1 day`, `10 minutes`).
- **`agenda`**: a time like `07:30` to hand sedge the day's events each morning.
- **`refresh`**: how often to fetch the calendar, in minutes (default 5).

In `sedge`, say "brief me ten minutes before each meeting, with what you know about who's in it"
or "every morning at 7:30, tell me what's on today". The agent can also ask, with the **`events`**
action: "what's on tomorrow?".

Recurring events, single occurrences that moved or were cancelled, and all-day events are read as
the calendar has them; times in a zone the calendar names are read in that zone.

## Changes to your plans

`calendar-changes` takes a snapshot of upcoming events (`days`, default 30). Every five minutes
(`minutes`) it checks the overlapping part of the two windows. You hear about additions, edits
and removals, including a meeting moved out of the window. A meeting simply passing or entering
the window won't wake the agent. Try the condition `event = changed` for edits only.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
