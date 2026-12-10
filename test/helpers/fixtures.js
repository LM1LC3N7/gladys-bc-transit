// -----------------------------------------------------------------------------
// Payloads shared by the suites. The Transitous ones follow
// api.transitous.org (trimmed to the fields the integration reads); the
// alerts are GTFS-Realtime, encoded by the test encoder, as the open data
// server serves them (alerts.pb?operatorIds=…).
//
// Stops are landmarks of the stop table (gtfs/stops.json), where the stop
// code is the stop_id (six digits):
//   101632   Douglas St at Fort St             Victoria (the 95 calls there)
//   101625   Douglas St at Fort St             Victoria, the other side
//   100002   Legislature Exch                  Victoria (the 95)
//   102211   Legislature Exch Bay D            Victoria and Cowichan Valley
//   100000   UVic Exch Bay D                   Victoria (the test house)
//   103079   Orchard Park Exchange Bay G       Kelowna (no Transitous)
// Route ids carry the system ("17-VIC", "95-VIC", "97-KEL"); the routes the
// tests make call at a stop are synthetic. The rapid lines of the lines
// device are vic_95, kel_97 and nan_1.
// -----------------------------------------------------------------------------

import { NETWORK } from '../../src/network.js';
import { encodeFeed } from './gtfsRealtimeEncoder.js';

/** Victoria, Kelowna: the operator ids of the tests. */
export const VICTORIA = 48;
export const KELOWNA = 47;

/** The feeds of Victoria, as the stubs key them. */
export const TRIP_UPDATES = NETWORK.realtime.tripUpdatesUrl(VICTORIA);
export const ALERTS = NETWORK.realtime.alertsUrl(VICTORIA);

/** The Transitous prefix of Victoria. */
export const TRANSITOUS_PREFIX = 'ca-bc-Victoria-Transit_';

// --- Service alerts ------------------------------------------------------------

/** The route_id of a line of NETWORK.lines. */
export const routeOf = (lineId) => NETWORK.lines.find((line) => line.id === lineId).routeIds[0];

/** An alert about a whole route (no stop named). */
export function lineAlert(lineId, text = '95: detour on Douglas St.', extra = {}) {
  return {
    effect: 1, // NO_SERVICE
    severity: 3,
    informedEntities: [{ agencyId: '0', routeId: routeOf(lineId) }],
    headerText: [{ text, language: 'en' }],
    ...extra,
  };
}

/**
 * An alerts feed, encoded. Dated now by default: a feed older than 10 minutes
 * makes every line unknown (src/api/lines.js).
 */
export function alertsFeed(alerts = [], timestamp = Math.floor(Date.now() / 1000)) {
  return encodeFeed({
    timestamp,
    entities: alerts.map((alert, index) => ({ id: `alert-${index}`, alert })),
  });
}

// --- Transitous ---------------------------------------------------------------

/**
 * /v5/stoptimes for one stop: departures `minutes` from `now` (ms). The
 * default route is the 17, leaving from Langford Exch (Jacklin Rd) Bay E.
 */
export function stopTimesPayload(now, entries) {
  const iso = (ms) => new Date(ms).toISOString();
  const prefix = TRANSITOUS_PREFIX;
  return {
    stopTimes: entries.map(
      (
        {
          minutes,
          routeId = '17-VIC',
          shortName = '17',
          headsign = 'Downtown',
          stopId = '101632',
          delayMinutes = 0,
          cancelled = false,
          realTime = false,
          pickupType = 'NORMAL',
        },
        index,
      ) => ({
        place: {
          name: 'Langford Exch (Jacklin Rd) Bay E',
          stopId: `${prefix}${stopId}`,
          departure: iso(now + (minutes + delayMinutes) * 60_000),
          scheduledDeparture: iso(now + minutes * 60_000),
          pickupType,
        },
        realTime,
        headsign,
        tripId: `20261011_04:31_${prefix}T${index}`,
        routeId: `${prefix}${routeId}`,
        routeShortName: shortName,
        cancelled,
        tripCancelled: false,
      }),
    ),
  };
}
