# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [0.1.4] - 2026-12-31

### Fixed

- A stop BC Transit no longer serves said "No upcoming departure". The device, the dashboard card and the
  scene action now say "Stop no longer served" (« Arrêt plus desservi »), and the stop search and the
  nearby stops leave it out. Your device and its number stay, and it works again by itself if the stop is
  served again. The 6 stops concerned: 144010, 144030, 144295, 149003, 559001 and 559002.
- Stop 140322 (Kelowna, Hollywood Rd N at Aurora Cr), renumbered 140335 at the same place, works again
  under the number you chose. The search proposes the new number.
- When Transitous does not know a stop, the departures are said to be unavailable, not the whole service.
- A short failure of BC Transit no longer empties the devices nor loses events. They show 999 or "Unknown"
  after about 3 minutes, three failed reads in a row at least; it was after three failed reads, one minute
  when the refresh interval is 30 seconds. "Departure approaching" forgets the thresholds crossed
  meanwhile only after 5 minutes without a good read.
- "Line status changed" starts, once, for a line that went down or came back while BC Transit was not
  answering, or while its alerts were too old, at the first good read. Such an event was lost.
- Gladys refusing the values for a moment (a restart) is no longer said to be a failure of BC Transit.
- A vehicle that left while BC Transit was not answering is no longer announced when it answers again.

### Changed

- The stop list is up to date (timetable of 2026-12-31): 37 more stops. Every stop keeps its number: your
  devices stay as they are.

## [0.1.3] - 2026-12-31

### Fixed

- When a system publishes no real time and its timetable stands in, a quiet stop next to a busy one could
  say "no departure", or miss departures: Transitous also answered for the stops around it, whose buses
  filled the list. Only the stop itself is asked now, for instance 100889 and 120084. The lines and
  directions given with a stop, by the stop search and in the suggestions, no longer miss some for the same
  reason. The number of requests does not change.

## [0.1.2] - 2026-12-31

### Fixed

- Requests that fail together count as one failure (configuration saves during an outage):
  each one doubled the pause of the source, up to 6 hours without data after a
  short outage. A good answer already on its way does not lift the pause any
  more; it puts the count of failures back to one.
- Stops always in error, however many, no longer hold back the others of the timetable: after a
  pause, those that failed the least are read first (the ones in error wait two minutes at most).
- "Departure approaching" trigger: it fires once per departure and threshold. It could start a scene several
  times for one bus when the estimate went back and forth around the threshold (6, 5, 6, 5 minutes), or, with the
  timetable, when the list also holds the same trip of the next days.
  An outage, a changed configuration, or the timetable standing in for an empty or stale real-time feed (and back)
  does not announce the same bus again.
- The same trigger: a bus missing from one refresh, just when it crosses the threshold, now fires at
  the next one.

### Security

- `ws` 8.23.4 in the lock (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr,
  GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525);
  the development tools updated there too (`npm audit`: 0).

## [0.1.1] - 2026-12-10

### Added

### Added

- First version, derived from gladys-london-transit (the code base shared
  with gladys-mississauga-transit, gladys-stm and the other Canadian
  networks), for the 35 bus systems of British Columbia outside Metro
  Vancouver published by the BC Transit open data (Victoria, Kelowna,
  Nanaimo, Kamloops, the Fraser Valley…): one integration, the system of a
  stop known from its number.
- Next departures of every stop, in real time, without any key or account
  (GTFS-Realtime TripUpdates, one feed per system, read only for the systems
  of the watched stops; a system failing fails its own stops only).
- A system whose feed holds no trip at all is never "no departure": the
  Transitous timetable stands in, marked "~" (read at most every two minutes
  per stop), where Transitous loads the system; elsewhere the departures are
  unknown.
- Status of the rapid lines of the systems in use (Victoria 95, Kelowna 97,
  Nanaimo 1), from the service alerts of each system; a system whose alerts
  fail or are stale has its lines unknown, the others are read.
- "Systems" setting (optional): narrows the stops near the home, the stop
  search and the rapid lines to the systems chosen; by default, the systems
  of the watched stops.
- The closest stops suggested from the house location; stop search by name
  or number, in the stop list shipped with the image (11,232 stops); the
  destination of a real-time trip from the stop list when Transitous does
  not load the system.
- No brand in any displayed name (device prefix: the system, "Victoria –"),
  BC Transit named as the source of the data in the documentation and the
  status line, as its Open Data Terms of Use ask.

[Unreleased]: https://github.com/LM1LC3N7/gladys-bc-transit/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/LM1LC3N7/gladys-bc-transit/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/LM1LC3N7/gladys-bc-transit/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/LM1LC3N7/gladys-bc-transit/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/LM1LC3N7/gladys-bc-transit/releases/tag/v0.1.1
