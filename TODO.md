# TODO

## Decisions

- **Version 0.1.0** set by hand in package.json, the lock, the manifest and
  `docker_image` (first release; the Release workflow takes over after). No
  test pins it (`test/release.test.js` only checks that the four agree).
- **Base**: gladys-london-transit (published, reviewed APPROVED at lot 31
  wave 1, which carries the r1 fixes of gladys-mississauga-transit: monotonic
  age of the readings, line message bounded to 500 characters, headsign cut
  to 200, no brand in displayed names), copied whole: `src/app.js` tested
  outside `index.js`, `src/devices/outage.js`, empty / headerless / stale
  alerts never "Normal", growing pause per source after 429/5xx
  (`Retry-After` kept), bounded bodies, monotonic clock, category
  `transport`, 30 s floor. The template's dead code (camera, light, plug,
  motionSensor, switchDevice, weatherStation, scenes, widgets, weather and
  their tests) is removed.
- **Access and terms re-checked 2026-12-10**: the BC Transit Open Data page
  (`www.bctransit.com/open-data/`) lists 51 systems, 35 distinct operator
  ids, each with its static GTFS and its GTFS-Realtime feeds on
  `bct.tmix.se`, all 200 without key, account or form. The "Terms of Use"
  read in full: limited, **revocable**, non-exclusive licence to use,
  reproduce and redistribute the data; BC Transit must be indicated as the
  source; no use of BC Transit's domain name, trade-marks or official marks
  (or confusingly similar variations); "as is", "as available"; no
  liability; indemnification; may change without notice. Nothing restricts
  new users nor asks for a registration.
- **One integration for every system, chosen by `operatorIds`**: the
  `operators` setting (multi_select, values the operator ids as strings,
  which is what the Gladys form stores) is optional. Empty by default: the
  systems in use are those of the polled stops (the stop table knows them),
  and the suggestions near the house look at every system. Ticked: the
  suggestions, the stop search and the rapid lines are bounded to them; a
  stop typed by its full number still works in any system (its own feed is
  read). Rationale: a non-technical user has nothing to choose; the setting
  helps a home between two systems (Duncan, the Fraser Valley).
- **One feed per system, not one combined request**: `operatorIds=48,47`
  works, but an unknown or withdrawn id then vanishes silently inside the
  merge. Read alone, each system has its own cache, in-flight read, decode
  and pause (`sourceKey` keeps the `operatorIds` query): one system failing
  fails its stops only, and an empty system is visible.
- **A feed with a header and no entity is not "no departure"**
  (`NoRealtimeError`): it is what the server answers for an id it does not
  know (15 bytes, checked 2026-12-10), so a withdrawn feed would otherwise
  read "no bus" forever. The stop reads the Transitous timetable instead
  (marked "~", read at most every 2 minutes per stop) where Transitous loads
  the system, else the read fails and the outage path shows the departures
  unknown. A feed without a header timestamp is refused the same way. Side
  effect, accepted: a small system with no bus at all at night shows its
  timetable or "unknown", not "no departure". Review r1 (M5): that case is
  not a disconnection (the server answers): the status line stays
  `connected` and reads "Kelowna: no service or an empty real-time feed
  right now, departures unknown"; several systems failing for several
  reasons are all said (3 at most). A TripUpdates header over 10 minutes
  old (M2) is treated the same way (timetable "~" or unknown), never served
  as live predictions. A timetable departure beyond 12 hours (M3) is left
  off the board (it would publish 999, the "no departure" sentinel).
- **A feed gone** (review r1, I3): a 404/410 (any 4xx but 429) or a body that
  is not a feed (HTML, empty, no header) is kept as a negative cache per
  system for one refresh interval: one request per system and cycle,
  whatever the number of stops. 429/5xx/timeouts keep the growing pause of
  `src/api/http.js`. The cache floor carries the same tenth of tolerance as
  the interval (M1: the 30 s setting reads every 30 s, not every 60 s).
- **Refresh loop** (review r1, M6): devices are refreshed 4 at a time, so a
  system whose feed hangs (10 s) does not hold the others; the feeds of a
  system stay shared (one read in flight).
- **A stop shared by two systems** (85 stops) reads both feeds and merges
  them; one failing fails the stop (half a board would read as "that route
  is not coming"). Its device is prefixed with the bigger system.
- **Rapid lines**: Victoria 95, Kelowna 97, Nanaimo 1 (route ids `95-VIC`,
  `97-KEL`, `1-NAN`; feature keys `vic_95`, `kel_97`, `nan_1`, forever). The
  lines device only holds the lines of the systems in use; a system without
  a rapid line has no lines device. Each system's alerts are read apart: a
  failing or stale one makes its lines `Unknown`, the others are read; all
  failing throws (outage path). Names "Victoria 95"…, not "Blink" nor
  "RapidBus" (operator brands). The route ids are pinned by a test with
  literal values, checked against `gtfs/routes.json` (review r1, I1).
- **Line names in the destinations** (review r1, I4, decision of the
  orchestrator, 2026-12-10): "Blink - to Downtown", "Nanaimo Rapid Line - to
  …" are kept as they come. They are headsigns of the licensed GTFS data,
  shown as data (the destination of a bus), never as the name of the module,
  of a device or of a widget; the code is unchanged.
- **Alerts of a withdrawn id** (review r1, out of count, accepted): a header
  without any alert reads "Normal", which cannot be told apart from "no
  alert"; only the TripUpdates feed of the same system would say it.
- **Alert texts**: alerts are protobuf (not the JSON form of LTC). A generic
  capital title ("STOP CLOSURE") or no title gives way to the description,
  flattened to one line; the "ds-…" alerts without any text keep an empty
  message. An alert naming a stop of a rapid line is a notice
  (`stopAlertsAsNotices`).
- **Headsigns**: Transitous does not load 14 systems (Kelowna among them):
  the stop table keeps, per route and direction, the headsign most trips
  carry; a real-time trip without a Transitous description takes it.
- **No logo, cover without logo; no brand in displayed names**: the terms
  forbid the use of BC Transit's domain name, trade-marks and official
  marks. Store name "BC Bus Departures" (17 characters: the province, not
  the operator), device prefix the system ("Victoria – "), lines device
  "BC – Rapid lines", `NETWORK.operator` "BC", widgets "Bus departures" and
  "Rapid line status"; the server is "the open data server" in messages.
  "BC Transit" appears only as the source of the data, as the terms require:
  README, docs/en.md, docs/fr.md, THIRD_PARTY_NOTICES.md, the manifest link
  to the terms, and the status line (`SOURCE`, with the data on screen);
  `test/manifest.test.js` forbids it anywhere else in the manifest and the
  code. Trademark notice in the four texts. Cover: the generated bus card of
  the sisters, in colours of its own (plum and gold, not BC Transit's).
- **Repository name** `gladys-bc-transit` kept (decision of the lot: the
  repository was created and reserved under that name; it is not a
  displayed name).
- **Stop codes**: 6 digits, the stop_id itself, never padded
  (`stopCodeDigits: null`). Garages carry codes too: harmless.
- **Landmarks** (tests, docs): Langford Exch (Jacklin Rd) Bay E 101632,
  Legislature Exch 100002 (the 95), Douglas St at Fort St 100032 (shared),
  UVic Exch Bay D 100000 (the test house), Orchard Park Exchange Bay G 103079
  (Kelowna).
- **Tests**: no real response is committed; fixtures are synthetic
  (`test/helpers/gtfsRealtimeEncoder.js`). The live feeds were read from the
  VM on 2026-12-10 (results in CLAUDE.md "Data sources"). `gtfs/` is the
  operator's data, redistributed under its terms (not a captured response).
- **Workflows**: the template's `.github/` is kept as created; nothing
  changed by hand.
- **Dockerfile**: the neighbour's (copies `gtfs/`, `LICENSE` and
  `THIRD_PARTY_NOTICES.md`).
- **No `keywords`** in the manifest; `countries: ["CA"]` with
  `gladys_version: ">=5.3.0"` (multi_select in `config_schema` is older).
- **Stops always in error** (review pause r1, I1): the pause of Transitous is shared by
  every stop, so after it the one that failed the least in a row goes first, for two
  minutes at most (`mustYield`, src/api/http.js); a stop that has not asked for five
  minutes (removed) is not waited for.
- **One bus, two sources** (review pause r1, I2): the feed names a call by its trip and
  stop_sequence, the timetable by its trip and planned time. When the timetable stands in for the feed, or back, a call
  not known under its new name takes the memory of the call of the same trip planned
  within 5 minutes (`passageOf`, src/scenes/triggers.js). The planned time of the feed
  is `time - delay`: on 2026-12-31 it was the time of Transitous to the
  second for 53 calls out of 53 at 3 stops of Victoria, and 21 of 17,858 predictions
  had no delay. The two calls of a loop were 8 to 48 minutes apart in Victoria and
  Kelowna, or one minute apart (the same stop twice in a row: the board shows one).
  Kept in memory only: a restart forgets it.

## Open questions for Louis

- None.

## Next

- The licence is revocable and the terms may change without notice: check
  the terms page before each release.
- Check a header-only feed of Victoria at night (no Victoria night feed was
  seen: the VM read it at 18:45 local time).
- Regenerate `gtfs/` (`npm run update-stops`) before each release: the
  archives are rebuilt every night, new stops come with service changes.
- Review r2 minors of the sisters still open here too: scene doc note that
  999 also means outage, live next-retry delay, bilingual error for a cut
  body, the 5-minute
  future-header tolerance pinned by +4 / +6 min tests.

## Next patch

Next patch (review r3 minors): refresh healthy networks before the Transitous fallback queue; pin REFRESH_CONCURRENCY with a test; test an empty fallback timetable.

Next patch: at the start, a healthy stop placed after K stops in error waits 2^K - 1 minutes once (src/api/http.js), the CHANGELOG says however many

Next patch: say in the docs (EN, FR) that after an outage a threshold may start late, and advise {{minutes}} in the message
