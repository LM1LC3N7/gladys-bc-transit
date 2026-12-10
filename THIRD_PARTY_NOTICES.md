# Third-party notices

BC Bus Departures for Gladys (gladys-bc-transit)
Copyright 2026 the gladys-bc-transit contributors, Apache License 2.0
(see LICENSE).

## Code

This product includes software adapted from:

- gladys-transport-commun-lyonnais
  (https://github.com/prohand/gladys-transport-commun-lyonnais), licensed
  under the Apache License 2.0: src/devices/pollSchedule.js, stateCache.js,
  readings.js, featureRange.js, publish.js, refreshLoop.js, and the
  structure of index.js, src/devices/index.js, src/scenes/ and src/widgets/.
- integration-template-js
  (https://github.com/GladysAssistant/integration-template-js), licensed
  under the Apache License 2.0: the GitHub workflows, the release script, the
  Dockerfile and the lint configuration.
- gladys-london-transit (https://github.com/LM1LC3N7/gladys-london-transit),
  gladys-mississauga-transit, gladys-stm and their sister integrations,
  licensed under the Apache License 2.0: the rest of the code.

The only runtime dependency, @gladysassistant/integration-sdk, is licensed
under the Apache License 2.0.

## Data

Source: BC Transit.

This product includes data derived from the BC Transit static GTFS
(gtfs/stops.json, gtfs/routes.json: stop codes, names and positions, route
labels, the most common headsign of each route and direction), used,
reproduced and redistributed under the BC Transit Open Data Terms of Use:
https://www.bctransit.com/open-data/terms-of-use/

Feeds listed on the BC Transit Open Data web page:
https://www.bctransit.com/open-data/

BC Transit grants a limited, revocable and non-exclusive licence; it retains
all rights, title and interest in the data. The data are provided "as is"
and "as available", without warranty of any kind. BC Transit may withdraw
this licence or change these terms at any time; a copy of the data shipped
here is then to be withdrawn too. Their use here does not suggest any
official status, nor that BC Transit endorses this software. No domain name,
trade-mark or official mark of BC Transit is used beyond naming the source of
the data, as the terms require.

Data sources (not distributed with this software):

- BC Transit static GTFS, one archive per operator id
  (https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=<id>);
- BC Transit GTFS-Realtime trip updates and service alerts
  (https://bct.tmix.se/gtfs-realtime/tripupdates.pb?operatorIds=<id>,
  https://bct.tmix.se/gtfs-realtime/alerts.pb?operatorIds=<id>), under the
  same terms;
- Transitous (https://transitous.org/sources/), community routing service
  built on the BC Transit timetables and OpenStreetMap (© OpenStreetMap
  contributors, ODbL).

## Trademarks

BC Transit and its logo are trade-marks or official marks of BC Transit; this
integration is unofficial, not affiliated with nor endorsed by BC Transit.
