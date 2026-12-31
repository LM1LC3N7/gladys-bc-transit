# CLAUDE.md

Guidance for Claude Code (and any other contributor) working in this repository.

## What this project is

An **external Gladys Assistant integration** for the bus systems of British
Columbia outside Metro Vancouver (Victoria, Kelowna, Nanaimo, Kamloops, the
Fraser Valley and 30 others), all published by the BC Transit open data
server, one feed per "operator id". It runs as a Docker container next to a
Gladys instance, talks to Gladys through the official SDK
(`@gladysassistant/integration-sdk`, v0.16), and publishes **read-only**
devices: one per watched stop, one for the status of the rapid lines
(Victoria 95, Kelowna 97, Nanaimo 1) of the systems in use.

Unofficial: not affiliated with nor endorsed by BC Transit. Data source: BC
Transit (static GTFS shipped as a stop table in `gtfs/`, GTFS-Realtime
TripUpdates and service alerts, keyless), under the BC Transit Open Data
Terms of Use (limited, **revocable** licence; BC Transit must be named as
the source; no use of its domain name, trade-marks or official marks), and
Transitous (directions, stop descriptions, the timetable fallback). **No key
anywhere. No BC Transit logo nor name in any displayed name** (see TODO.md
"Decisions"): devices are prefixed with their system ("Victoria – "), the
lines device is "BC – Rapid lines", the store name is "BC Bus Departures".
"BC Transit" appears only where the data source is named (docs, README,
THIRD_PARTY_NOTICES.md, the manifest link to the terms, `SOURCE` in
src/status.js); `test/manifest.test.js` enforces it.

**Several systems in one integration** (new compared with the sisters):
`OPERATORS` in `src/network.js` lists the 35 operator ids of the open data
page; each stop of the table carries the ids of its systems (85 stops are
shared by two). A stop reads the TripUpdates of its own systems only
(`src/api/realtime.js`: one cache, one in-flight read and one pause per
operator id); the lines device shows the lines of the systems in use
(`effectiveOperators` in `src/config.js`: the `operators` setting, else the
systems of the polled stops). A system whose feed holds no trip at all
(`NoRealtimeError`) reads the Transitous timetable (`fallbackDepartures`,
two minutes per stop at most) where Transitous loads it, else fails.

**Inactive shared code.** No docked bike share (`NETWORK.bike` is null):
`src/api/bikes.js` and `src/devices/bikeStation.js` stay, unused, to keep the
code identical to the sister repositories, and so do the `stopFeed` and
`lineAlerts` paths of the TTC, the JSON alerts decoder of LTC
(`decodeAlertsJson`), the `scheduleOnly` timetable path, the `stopCodeDigits`
padding and the `tidyHeadsign` hook of MiWay. `NETWORK.realtime.keyless`
hides every key setting, button and message.

**Design goal: usable by somebody who is not technical.** Nothing to type to
start: the house location (`location: true`) gives the suggested stops, there
is no key, no system to choose, and the connection status line
(`src/status.js`) says what to do next. Keep it that way: every new setting
needs a default that works, and every failure a message that says what to
do.

**Sister integrations.** `gladys-translink` (Vancouver), `gladys-octranspo`
(Ottawa), `gladys-rtc-quebec` (Québec), `gladys-ttc` (Toronto),
`gladys-calgary-transit` (Calgary), `gladys-edmonton-transit` (Edmonton),
`gladys-york-region-transit` (York Region), `gladys-mississauga-transit`
(MiWay), `gladys-london-transit` (London, Ontario) and this one share this
code base, derived from `gladys-stm` (Montréal). Everything that names the
network lives in `src/network.js`, its data in `gtfs/`, its texts in the
manifest and the docs.

## Commands

```bash
npm ci
npm test               # node --test --test-timeout=60000, no network access
npm run lint           # eslint
npm run format         # prettier --write .
npm run format:check   # what CI checks
npm run update-stops   # regenerate gtfs/ from the 35 static GTFS archives (network)
node scripts/mutants.mjs   # mutants of scripts/mutants.json: each must fail the suite
npx github:GladysAssistant/integration-store .   # store admission checks
```

Run `npm test`, `npm run lint` and `npm run format:check` before every commit:
CI (`.github/workflows/ci.yml`) runs the three. The CI minutes are counted:
batch the pushes (one push a day at most, unless asked otherwise).

## Layout

```
index.js                      builds the SDK object, starts src/app.js
src/app.js                    SDK wiring: handlers, lifecycle, status (tested on a fake Gladys)
src/network.js                the systems (OPERATORS), their feeds, the rapid lines
src/config.js                 defaults, type coercion, watch-list mini-syntax, request estimate
src/configLoader.js           getConfig() on `connected`, tried again until it answers
src/api/http.js               fetch with timeout, User-Agent, pause per source (/data), bounded bodies
src/api/stops.js              the stop table (gtfs/): code → stop_ids, search, nearby, route labels
src/api/gtfsRealtime.js       minimal GTFS-Realtime decoder (watched stops only; alerts)
src/api/realtime.js           operator feeds (key or open): departures, feed caches, errors
src/api/lines.js              line status from the service alerts (GTFS-RT or translated JSON)
src/api/bikes.js              bike share GBFS client, per-cycle cache, station search
src/api/transitous.js         Transitous: departures of a stop code, descriptions
src/status.js                 the connection status line: what the user must do next
src/devices/index.js          device registry (typed + suggested + created) + manifest actions
src/devices/suggestions.js    the stops and bike stations closest to the house
src/devices/stop.js           one device per watched stop
src/devices/lineStatus.js     the line status device
src/devices/bikeStation.js    one device per watched bike station
src/devices/pollSchedule.js   drops the poll ticks inside the configured interval
src/devices/stateCache.js     drops the states that did not move since the last read
src/devices/publish.js        publishes only to the features the created device has
src/devices/readings.js       last reading per device, shared with the widgets
src/devices/refreshLoop.js    the container's own ticker over the created devices
src/devices/outage.js         reads failing in a row, for 3 min: unknown states, status line
src/scenes/triggers.js        scene events, computed between two polls of a device
src/scenes/actions.js         scene actions: a fresh read handed to the scene
src/widgets/index.js          dashboard widgets
scripts/update-stops.mjs      generates gtfs/ from the static GTFS (ZIP + CSV, no dependency)
gtfs/                         the stop table, shipped with the image
test/                         node:test suites; helpers: fake SDK, fetch stub, GTFS-RT encoder, fixtures
docs/en.md, docs/fr.md        user documentation (re-hosted by Gladys)
gladys-assistant-integration.json   the store manifest
```

Keep the separation: `index.js` holds no transit logic, `src/api/` only reads
the sources, `src/devices/` only turns a reading into features, `src/scenes/`
and `src/widgets/` only turn a blueprint's `read` into events, outputs and
cards.

## Data sources: what is known and how

- **Open data page**: `www.bctransit.com/open-data/` lists, per system, the
  static GTFS (`bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=<id>`)
  and the GTFS-Realtime alerts, trip updates and vehicle positions
  (`bct.tmix.se/gtfs-realtime/{alerts,tripupdates,vehicleupdates}.pb?operatorIds=<id>`),
  all 200 without key (2026-12-10). 51 systems on the page, 35 distinct ids
  (13 is the whole Fraser Valley, 26 Kitimat-Stikine…). Terms:
  `www.bctransit.com/open-data/terms-of-use/` (limited, revocable,
  non-exclusive licence to use, reproduce and redistribute; BC Transit
  indicated as the source; no use of its domain name, trade-marks or official
  marks; "as is"; indemnification; may change without notice).
- **Static GTFS** (2026-12-10, `feed_version` 202612090, publisher Consat):
  35 archives, 22 MB in all (Victoria 14 MB). 11,232 stops with a code, the
  code **equals the stop_id**, always 6 digits ("100002"); 85 codes appear in
  two systems (regional routes reaching a city: Cowichan Valley in Victoria,
  Nanaimo), same stop, merged in the table with both ids, the bigger system
  first. Garages have codes too ("999999 Kitimat Garage"). Route ids carry the
  system ("95-VIC", "97-KEL", "1-NAN"), never shared; short names are the
  labels. Trip headsigns per route and direction are stable ("Blink - to
  Langford"): `gtfs/routes.json` keeps the most common one (`headsigns`).
  Stop names are mixed case already.
- **Stops gone from the GTFS**: `update-stops` keeps every key in place. One whose
  stop_ids the GTFS has no more goes in `retired` of `gtfs/stops.json`: never
  proposed, still read, "Stop no longer served" once neither the real time nor Transitous has it
  (2026-12-31: 11,269 codes, 7 of them retired). Merely suspended stops, still in the GTFS, are not retired.
  `npm run update-stops -- <folder>` reads local archives (`<id>.zip`).
- **Renumbered stops**: `NETWORK.gtfs.renumbered` (old code → new one, same place, name and
  route, checked by hand; 140322 → 140335): the old code stays and is read by the ids of the
  new one. It is `retired` (never proposed) but not `removed` (never said "no longer served").
- **Real time**: one TripUpdates per id, `application/x-protobuf`, no
  Last-Modified, header rebuilt every 15 to 18 s (02:51:03, 02:51:21,
  02:51:39 UTC, Kelowna). Victoria 0.46 MB, 10,916 stop time updates, every
  one on a stop and a route of the table; RT trip ids are the static ones
  (316 of 316). Several ids in one request work (`operatorIds=48,47`), no id
  answers every system (1.1 MB); **an unknown id answers 200 with a header
  only (15 bytes)**: hence `NoRealtimeError` for a feed without any entity.
- **Alerts**: protobuf, fresh (header of the minute). Victoria: 72 alerts,
  the "ft-…" ones with texts (generic title "STOP CLOSURE" + description),
  the "ds-…" ones without any text, effect NO_SERVICE, naming a stop, a route
  and stop, or trips (selectors without route nor stop, ignored). Kelowna:
  "Route 88 departure time changed" (route only, MODIFIED_SERVICE). With
  `stopAlertsAsNotices`, an alert naming a stop of a rapid line is a notice.
- **The decoder** (`src/api/gtfsRealtime.js`) is the sisters' one,
  cross-checked against `gtfs-realtime-bindings` 2.2.0; `decodeTripUpdates`
  also counts the entities here. Re-run such a check if you touch the
  wire-format code.
- **Transitous**: 21 systems loaded, as `ca-bc-<Name>-Transit_<stop_id>`
  (`ca-bc-Victoria-Transit_100002`), each checked with one stop on
  2026-12-10 (`OPERATORS[].transitous`); not loaded: Kelowna, Kitimat-Stikine,
  Quesnel, Williams Lake, Revelstoke, Merritt, Mount Waddington, Salt Spring
  Island, Smithers, West Coast, Pemberton Valley, Clearwater, 100 Mile House,
  Ashcroft. Its real time was off for BC that day (`realTime: false`). Usage
  policy: open-source non-commercial, User-Agent with a contact, stay light —
  keep the caches.
- **Politeness** (`src/api/http.js`): every request names the integration;
  a 429, a 5xx or no answer pauses that source (origin + path, + the
  `operatorIds` of a feed: each system pauses alone) for 1 minute doubling to
  6 hours, never shorter than `Retry-After` (capped at 6 h); pauses run on
  the monotonic clock and are saved in `/data/pauses.json` dated on the wall
  clock; bodies are read up to 8 MB (errors 64 KB).
- Requests in flight together that fail together are one failure
  (`failuresInARow`: only a request sent after the last failure adds to the
  count); a good answer already on its way keeps the pause and puts the count back
  to one. A stop of the timetable that failed lets the ones refused
  meanwhile go first (`takesTurns`, `mustYield`).
- "Departure approaching" fires once per passage (`passage` of a departure: its
  trip and its call at the stop) and threshold; the thresholds fired survive
  an outage and a configuration change (`forgetSceneReading`), not a restart.
- A hole in the reads (`src/devices/outage.js`): an outage is 3 failures and 170 s; the thresholds
  not fired yet are forgotten after 5 min only. A line now unknown keeps its last known status
  (`lastKnownLines`), so its change is announced at the first good read. Gladys refusing the
  states (`PublishError`) is not an outage.

## Conventions

- ES modules, Node >= 22, no runtime dependency besides the SDK. Do not add
  one without a strong reason (the 256 MB sandbox is why the GTFS-RT decoder is
  hand-written).
- Prettier decides formatting; ESLint decides the rest.
- Comments explain **why**, in full sentences, in English.
- Every user-visible string in the manifest, actions and widgets is bilingual
  (`{ en, fr }`); text features follow the `language` setting.
- **External ids, feature keys, manifest keys are forever**: Gladys keys the
  devices, their history, the scenes and the dashboards on them. The line ids
  of `src/network.js` (`vic_95`, `kel_97`, `nan_1`) are feature keys, and
  the operator ids of `OPERATORS` are configuration values.
- **Features follow the core model.** Every feature has a numeric `min` and
  `max` (0/0 for text, `src/devices/featureRange.js`), `read_only` and
  `has_feedback`: Gladys answers HTTP 422 otherwise
  (`test/helpers/coreFeature.js` checks every device kind). Every device
  carries `poll_frequency` and `should_poll: true`: Gladys 5.3 polls them,
  and `src/devices/refreshLoop.js` covers the devices created before.
- **Created devices** are rebuilt from their params (`stop_code`, `routes`,
  `station_id`): never rename those params.
- **Versions belong to the Release workflow**: never edit `version` in
  `package.json` / the manifest, nor the `docker_image` tag, by hand.
- **Changelog**: every user-visible change adds a line under
  `## [Unreleased]` in `CHANGELOG.md`.
- **Never commit a personal stop**: use network landmarks in examples and
  tests (Langford Exch (Jacklin Rd) Bay E = 101632, Legislature Exch =
  100002 with the 95, Douglas St at Fort St = 100032 shared with Cowichan
  Valley, UVic Exch Bay D = 100000 the test house, Orchard Park Exchange Bay
  G = 103079 in Kelowna; see test/helpers/fixtures.js).
- Tests never touch the network: `test/helpers/stubFetch.js` routes `fetch`.
  They do read the real `gtfs/` table: a regeneration that drops a landmark
  shows there.

## Roadmap ideas

- Vehicle positions (`vehicleupdates.pb?operatorIds=<id>`), if a "where is
  my bus" feature is wanted.
- More rapid lines when the systems open them (a new line id is a new
  feature key: add, never rename).
- Ask the Transitous team for an explicit OK before the integration gets many
  users (their policy asks to be contacted for heavy use).
- Screenshots in the user documentation.
