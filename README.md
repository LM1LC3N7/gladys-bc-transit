# BC Bus Departures for Gladys

External integration for [Gladys Assistant](https://gladysassistant.com) that
brings the buses of British Columbia outside Metro Vancouver (Victoria,
Kelowna, Nanaimo, Kamloops, the Fraser Valley and 30 other systems) into your
smart home:

- **next bus departures in real time** for every stop;
- **status of the rapid lines** (Victoria 95, Kelowna 97, Nanaimo 1) of the
  systems you use, from the service alerts.

**Nothing to configure, no key, no account:** the integration reads the
location of the house from Gladys and offers the closest stops in the
Discover tab, named the way people know them ("Victoria – UVic Exch Bay D
(4 → Downtown)"). One integration serves every system: the system of a stop
is known from its number, and a configuration field narrows the stop search
to the systems you choose.

**Unofficial**: not affiliated with, nor endorsed by, BC Transit. BC Transit
and its logo are trade-marks or official marks of BC Transit; no BC Transit
logo nor name is used for the integration, its devices or its widgets (the
Open Data Terms of Use forbid the use of BC Transit's domain name,
trade-marks and official marks). **Data source: BC Transit**, under the
[BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use/)
([BC Transit Open Data](https://www.bctransit.com/open-data/)).

Metro Vancouver (TransLink) has its own integration:
[gladys-translink](https://github.com/LM1LC3N7/gladys-translink).

User documentation: [français](docs/fr.md) · [English](docs/en.md).

## What you get in Gladys

| Kind                  | Content                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------- |
| Devices               | one per stop (minutes to wait, route, summary), one for the rapid lines (status + text) |
| Dashboard widgets     | departures board, rapid line status                                                     |
| Scene triggers        | departure approaching (1–15 min), line disrupted / restored / notice                    |
| Scene actions         | read the next departures of a stop, read the status of a rapid line                     |
| Configuration buttons | find a stop by name or number                                                           |

Requires Gladys **5.3.0** or later.

## How it works

- **The systems**: the open data server publishes one feed per "operator id"
  (48 is Victoria, 47 Kelowna…); `src/network.js` lists the 35 ids of the
  open data page with the towns they serve.
- **The stop table** (`gtfs/stops.json`, `gtfs/routes.json`) is generated
  from the 35 static GTFS archives
  (`bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=<id>`, 22 MB in
  all) by `npm run update-stops` and ships with the image: 11,232 stops, each
  with the systems serving it (85 stops are shared by two systems, a regional
  route ending downtown), the route labels and, per route and direction, the
  headsign most trips carry. The stop number on the sign is the stop_id of the
  feeds (six digits).
- **Departures**: the GTFS-Realtime TripUpdates of each system
  (`bct.tmix.se/gtfs-realtime/tripupdates.pb?operatorIds=<id>`, open, no
  key), read once a minute per system for every watched stop of that system
  at once (not under 30 s apart, a configuration change aside; the server
  rebuilds them about every 15 s). A stop reads the feeds of its own
  systems only: a system failing fails its stops only. A system whose feed holds no trip at all (an id the server does
  not know answers exactly so) is never shown as "no departure": the
  timetable of [Transitous](https://transitous.org/sources/) stands in,
  marked "~", for the 21 systems Transitous loads; elsewhere the departures
  are unknown.
- **Rapid line status**: the GTFS-Realtime service alerts of each system
  (`alerts.pb?operatorIds=<id>`) every 2 minutes, for the lines of the
  systems in use only. A header older than 10 minutes makes the lines of that
  system `Unknown`; a system whose alerts fail has its lines `Unknown`, the
  others are read. Most alerts name a stop: an alert naming a stop of a line
  is a notice of that line, never a disruption.
- **Directions and stop descriptions**: [Transitous](https://transitous.org/sources/)
  where it loads the system, else the headsigns of the stop table.
- **Politeness**: a User-Agent naming the integration, one read of each feed
  per interval whatever the number of stops, bodies bounded (8 MB), and a
  pause per source and per system after a 429, a 5xx or no answer (1 minute
  doubling up to 6 hours, `Retry-After` kept), saved in `/data/pauses.json`.

## Development

```bash
npm install
npm test               # node --test, no network access
npm run lint           # ESLint
npm run format:check   # Prettier, as the CI runs it
npm run update-stops   # regenerate gtfs/ from the 35 static GTFS archives
node scripts/mutants.mjs   # the mutants of scripts/mutants.json, each must fail a test
npx github:GladysAssistant/integration-store .   # store admission checks
```

The project follows the official
[integration template](https://github.com/GladysAssistant/integration-template-js):
Node 22+, ES modules, the Gladys SDK as the only runtime dependency, a Docker
image published to GHCR by the Release workflow. It shares its code with
[gladys-london-transit](https://github.com/LM1LC3N7/gladys-london-transit),
[gladys-mississauga-transit](https://github.com/LM1LC3N7/gladys-mississauga-transit),
[gladys-translink](https://github.com/LM1LC3N7/gladys-translink),
[gladys-stm](https://github.com/LM1LC3N7/gladys-stm) and the other Canadian
networks: the network lives in `src/network.js`. See [CLAUDE.md](CLAUDE.md)
for the architecture and the conventions.

### Publishing a version

1. In GitHub: **Actions → Release → Run workflow**. It bumps the version
   everywhere, rolls the changelog, tags, builds the multi-arch image
   (`linux/amd64`, `linux/arm64`) and creates the GitHub Release.
2. The first time only: make the GHCR package **public**
   (`github.com/LM1LC3N7/gladys-bc-transit/pkgs/container/gladys-bc-transit`
   → Package settings → Change visibility). The store refuses an image it
   cannot pull.
3. Add the topic `gladys-assistant-integration` to the repository: the store
   indexer picks the integration up within the hour.

## Data and licences

- Stop list, real time and alerts: **source: BC Transit**, under the
  [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use/)
  (a limited, **revocable**, non-exclusive licence to use, reproduce and
  redistribute the data, BC Transit indicated as the source; no use of BC
  Transit's domain name, trade-marks or official marks; provided "as is" and
  "as available"; the terms may change without notice). Feeds listed on the
  [BC Transit Open Data](https://www.bctransit.com/open-data/) page. The
  licence being revocable, a feed may disappear: after 3 failed reads or 5
  minutes, the devices show the departures unknown rather than old values.
- Directions, stop descriptions and the timetable fallback:
  [Transitous](https://transitous.org/sources/) (free community service; the
  integration sends a User-Agent naming it, caches every description for a
  day and reads a timetable at most every two minutes per stop).
- Code: Apache License 2.0. Parts of `src/devices/` are adapted from
  [prohand/gladys-transport-commun-lyonnais](https://github.com/prohand/gladys-transport-commun-lyonnais)
  (Apache-2.0), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
