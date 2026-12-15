# @sedge-hq/calendar

## 0.2.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Watch for new, updated and cancelled events in a calendar.

### Patch Changes

- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.1.5

### Patch Changes

- [#114](https://github.com/sedge-hq/sedge/pull/114) [`2191b9b`](https://github.com/sedge-hq/sedge/commit/2191b9bf583cb035b6a7d8edf0f4090ccedcfb7c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Explain where to get a private iCal link and who can see events through it. Calendar setup no longer suggests publishing a private calendar. Calendar links remain separate from mail sign-in.

## 0.1.4

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.1.0

### Minor Changes

- [`7e66c04`](https://github.com/sedge-hq/sedge/commit/7e66c043d11cc9cfd1e6f5909fe2743c390d0bb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package with a `calendar` signal: it reads a calendar's iCal address and wakes sedge a while
  before each event (10 minutes by default), and each morning with the day's agenda if you set a
  time. Its `events` action lists a day's events. Recurring, moved and cancelled events are read as
  the calendar has them.
