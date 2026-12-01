# @sedge-hq/calendar

## 0.1.0

### Minor Changes

- [`7e66c04`](https://github.com/sedge-hq/sedge/commit/7e66c043d11cc9cfd1e6f5909fe2743c390d0bb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package with a `calendar` signal: it reads a calendar's iCal address and wakes sedge a while
  before each event (10 minutes by default), and each morning with the day's agenda if you set a
  time. Its `events` action lists a day's events. Recurring, moved and cancelled events are read as
  the calendar has them.
