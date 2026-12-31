// -----------------------------------------------------------------------------
// Transitous (https://transitous.org): the keyless half of the integration.
//
// Transitous is a free, community-run public transport routing service (MOTIS)
// that loads the operator's timetables — and, for some networks, its real-time
// feed — among a thousand other feeds. It needs no key, and it answers what
// the stop table (src/api/stops.js) cannot: which routes call at a stop, which
// way they go, and when the next ones leave.
//
// Its usage policy (https://transitous.org/api/) asks for a User-Agent naming
// the application and a contact (src/api/http.js sends it), for open-source,
// non-commercial use only, and to stay light: the stop descriptions are cached
// for a day, and the departures are only read when the user has no operator
// key (see src/devices/stop.js), never faster than every two minutes.
//
// Transitous ids are the GTFS ids prefixed with the feed of the system
// (`ca-bc-Victoria-Transit_100002`, src/network.js `OPERATORS`); 14 systems of
// 35 are not loaded by Transitous (Kelowna among them): their stops have no
// timetable fallback and no directions from here.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { readBodyJson, request } from './http.js';
import { NETWORK, OPERATORS, operatorById } from '../network.js';
import { normalizeRoute, routeLabel, stopByCode } from './stops.js';

const logger = createLogger({ name: 'transitous' });

export const TRANSITOUS_API_URL = 'https://api.transitous.org/api';

// What a stop is (the routes calling there) only changes with the operator's
// schedule, a few times a year: a day is plenty.
const DESCRIPTION_MAX_AGE_MS = 24 * 60 * 60_000;

/** Error of the Transitous API. */
export class TransitousError extends Error {
  /**
   * @param {string} message
   * @param {number} [status] the HTTP status, when it answered
   */
  constructor(message, status) {
    super(message);
    this.name = 'TransitousError';
    this.status = status;
  }
}

/**
 * The departures of a stop are unknown, which is not "no departure": Transitous
 * does not know the stop, or the operator serves it no more (`retired`).
 */
export class DeparturesUnavailableError extends TransitousError {
  /** @param {string} code the stop code */
  constructor(code) {
    const retired = stopByCode(code)?.retired === true;
    super(`Stop ${code} ${retired ? 'is not served any more' : 'is unknown to Transitous'}`);
    this.name = 'DeparturesUnavailableError';
    this.retired = retired;
    this.userMessage = retired
      ? {
          en: `Stop ${code} is no longer served: it was removed, moved or suspended. Choose another one with “Find a stop”, in the configuration.`,
          fr: `L’arrêt ${code} n’est plus desservi : il a été supprimé, déplacé ou suspendu. Choisissez-en un autre avec « Chercher un arrêt », dans la configuration.`,
        }
      : {
          en: `The timetable service (Transitous) does not know stop ${code} right now: departures unknown.`,
          fr: `Le service d’horaires (Transitous) ne connaît pas l’arrêt ${code} pour l’instant : passages inconnus.`,
        };
    /** The same in a few words, for the summary of the device. */
    this.summary = retired
      ? { en: 'Stop no longer served', fr: 'Arrêt plus desservi' }
      : { en: 'Timetable unavailable', fr: 'Horaire indisponible' };
  }
}

/**
 * Transitous is read one request at a time: a first read of several stops
 * while it is down sends ONE request, the 503 pauses the source, and the
 * others wait for it and are refused without a request.
 */
let queue = Promise.resolve();

function getJson(path, options) {
  const run = queue.then(() => getJsonNow(path, options));
  queue = run.catch(() => {});
  return run;
}

async function getJsonNow(path, { takesTurns = false } = {}) {
  const response = await request(`${TRANSITOUS_API_URL}${path}`, {
    headers: { Accept: 'application/json' },
    takesTurns,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new TransitousError(
      `Transitous ${path.split('?')[0]} answered HTTP ${response.status}`,
      response.status,
    );
  }
  return readBodyJson(response);
}

/** The Transitous prefix of each system Transitous loads. */
const PREFIXES = OPERATORS.filter((operator) => operator.transitous).map(
  (operator) => `ca-bc-${operator.transitous}_`,
);

/**
 * The Transitous prefix of a stop: the one of the first of its systems that
 * Transitous loads, or null (no timetable there).
 * @param {{ operators: number[] } | null | undefined} stop
 */
export function transitousPrefixOf(stop) {
  for (const id of stop?.operators ?? []) {
    const name = operatorById(id)?.transitous;
    if (name) return `ca-bc-${name}_`;
  }
  return null;
}

/**
 * Whether Transitous knows the timetable of a stop code.
 * @param {string} code
 */
export function hasTimetable(code) {
  return transitousPrefixOf(stopByCode(code)) !== null;
}

/**
 * The GTFS id behind a Transitous id: `ca-bc-Victoria-Transit_100002` →
 * `100002`. Trip ids carry a date before the prefix
 * (`20261209_18:40_ca-bc-Victoria-Transit_11739941:14580160:14828931`).
 * @param {unknown} transitousId
 */
export function gtfsId(transitousId) {
  const value = String(transitousId ?? '');
  let best = -1;
  let length = 0;
  for (const prefix of PREFIXES) {
    const at = value.lastIndexOf(prefix);
    if (at > best) {
      best = at;
      length = prefix.length;
    }
  }
  return best === -1 ? value : value.slice(best + length);
}

/**
 * The label of the route of a Transitous stop time: the one of the stop table
 * for its route_id, else the names Transitous gives.
 * @param {object} entry
 * @returns {string}
 */
function entryRoute(entry) {
  return String(
    routeLabel(gtfsId(entry?.routeId)) ||
      String(entry?.routeShortName ?? '').replace(/^0+(?=.)/, '') ||
      entry?.routeLongName ||
      entry?.displayName ||
      '',
  );
}

/**
 * A headsign without the route it repeats: TransLink writes "3 Main/To Marine
 * Dr Station" and "Canada Line To YVR-Airport", which a board already showing
 * the route reads as "Main/To Marine Dr Station" and "YVR-Airport"; the TTC
 * "Line 1 (Yonge-University) towards Finch Station", read as "Finch Station".
 * @param {string} headsign
 * @param {string} route
 */
export function tidyHeadsign(headsign, route) {
  // A headsign is a few words: the cap keeps the regexes below linear on a
  // hostile one (80 000 spaces).
  let value = String(headsign ?? '')
    .trim()
    .slice(0, MAX_HEADSIGN);
  const prefix = `${route} `;
  if (route && value.toLowerCase().startsWith(prefix.toLowerCase())) {
    value = value.slice(prefix.length);
  }
  // OC Transpo writes both languages, "Hospital ~ Hôpital": the "~" would
  // read as the scheduled-time mark of the boards.
  value = value.replace(/\s+~\s+/g, ' / ');
  // The TTC writes the direction, the route and its name before the
  // destination: "East - 114 Queens Quay East towards Carlaw".
  const towards = /\btowards\s+(.+)$/i.exec(value);
  if (towards) value = towards[1];
  // Calgary Transit writes its headsigns in capitals, "RICHMOND RD SW": they
  // read better as "Richmond Rd SW" (the city quadrants stay in capitals).
  // Opt-in: elsewhere a headsign in capitals is an acronym, "UBC".
  if (NETWORK.titleCaseHeadsigns && !/[a-z]/.test(value)) {
    value = value
      .toLowerCase()
      .replace(/(^|[\s/(-])\p{L}/gu, (letter) => letter.toUpperCase())
      .replace(/\b(Nw|Ne|Sw|Se)\b/g, (quadrant) => quadrant.toUpperCase());
  }
  value = value.replace(/^to\s+/i, '').trim();
  // A network may write its headsigns its own way (MiWay, a sister: "N
  // Bristol To Meadowvale", read "Meadowvale (N)"); BC has no such hook.
  if (NETWORK.tidyHeadsign) value = NETWORK.tidyHeadsign(value);
  return value || String(headsign ?? '').trim();
}

// Only the stop itself: by default Transitous answers for the stops around it
// too (the other side of the street, the next bay), and a busy one fills the answer:
// the quiet stop next to it would read as empty. One metre: some poles are drawn
// two metres apart.
const THIS_STOP_ONLY = '&radius=1&exactRadius=true';

/**
 * Whether a code stands for a whole station: asked by one id, its departures leave
 * from others. Asked alone, that id has none of its own.
 * @param {{ ids: string[], query: string[] }} stop
 */
const isStation = (stop) => stop.ids.length > stop.query.length;

/**
 * The next departures at one Transitous stop id, restricted to the GTFS stops
 * of the code: Transitous answers for every stop of a station group (the bus
 * bays around a SkyTrain station), and the sign of bay 2 is not the sign of
 * bay 1.
 * @param {string} id GTFS stop_id (a station answers for its platforms)
 * @param {number} count
 * @param {{ ids: string[], query: string[] }} stop the code: the GTFS stop_ids the
 *   departures may leave from, and the ones asked
 * @param {string} prefix the Transitous prefix of the stop's system
 * @param {{ takesTurns?: boolean }} [options] see `request`
 */
async function stopTimesAt(id, count, stop, prefix, options) {
  const ids = new Set(stop.ids);
  const payload = await getJson(
    `/v5/stoptimes?stopId=${encodeURIComponent(prefix + id)}&n=${count}` +
      (isStation(stop) ? '' : THIS_STOP_ONLY),
    options,
  );
  // A 200 without the list ({}, {"error": …}, a null list) is a failed read,
  // never "no departure": only an empty list says that.
  if (!Array.isArray(payload?.stopTimes)) {
    throw new TransitousError('Transitous /v5/stoptimes answered without a stopTimes list');
  }
  const departures = [];
  for (const entry of payload.stopTimes) {
    if (entry?.cancelled || entry?.tripCancelled) continue;
    const place = entry?.place ?? {};
    if (place.stopId && !ids.has(gtfsId(place.stopId))) continue;
    // A terminus: the trip ends here, nobody boards it.
    if (place.pickupType === 'NOT_ALLOWED') continue;
    const at = Date.parse(place.departure ?? place.arrival);
    const scheduled = Date.parse(place.scheduledDeparture ?? place.scheduledArrival);
    if (!Number.isFinite(at)) continue;
    const route = entryRoute(entry);
    departures.push({
      route,
      headsign: tidyHeadsign(entry.headsign, route),
      tripId: gtfsId(entry.tripId),
      // What the scenes follow. The trip alone is not enough: a quiet stop lists
      // the same one several days ahead, and a loop calls twice in one run.
      passage:
        entry.tripId && `${gtfsId(entry.tripId)}|${Number.isFinite(scheduled) ? scheduled : at}`,
      planned: Math.floor((Number.isFinite(scheduled) ? scheduled : at) / 1000),
      time: Math.floor(at / 1000),
      realtime: entry.realTime === true,
      delaySeconds: Number.isFinite(scheduled) ? Math.round((at - scheduled) / 1000) : 0,
    });
  }
  return departures;
}

/**
 * The next departures of a stop code, from Transitous: the timetable, and the
 * operator's real time where Transitous has it (`realtime: true`).
 *
 * @param {string} code the stop code of the sign
 * @param {{ count?: number, takesTurns?: boolean }} [options] `takesTurns`: see `request`
 * @returns {Promise<{ route: string, headsign: string, tripId: string, passage: string,
 *   time: number, realtime: boolean, delaySeconds: number }[]>}
 */
export async function stopTimes(code, { count = 10, takesTurns = false } = {}) {
  const stop = stopByCode(code);
  if (!stop) {
    throw new TransitousError(`Stop ${code} is not in the stop table`);
  }
  const prefix = transitousPrefixOf(stop);
  if (!prefix) {
    throw new TransitousError(`Stop ${code}: Transitous does not load its system`);
  }
  const reads = await Promise.allSettled(
    stop.query.map((id) => stopTimesAt(id, count, stop, prefix, { takesTurns })),
  );
  // One id Transitous does not know (404), a quay taken away, leaves the others.
  const failed = reads.find(({ reason }) => reason && reason.status !== 404);
  if (failed) throw failed.reason;
  const lists = reads.filter(({ status }) => status === 'fulfilled').map(({ value }) => value);
  if (lists.length === 0) throw new DeparturesUnavailableError(code);
  return lists.flat().sort((a, b) => a.time - b.time);
}

/** The longest headsign read; the rest is cut. */
const MAX_HEADSIGN = 200;

/** @type {Map<string, { at: number, value: object }>} per stop; `at` on the monotonic clock. */
const descriptions = new Map();

/** Forget every stop description (tests). */
export function clearTransitousCache() {
  descriptions.clear();
}

/**
 * The routes calling at a stop, each with its direction — what tells
 * "Davie St @ Bidwell St (6 → Downtown)" from the stop across the street —
 * and the trips seen there, which name the route and the direction of a
 * real-time prediction whose feed only carries the trip. Cached for a day;
 * `null` when Transitous cannot answer (the caller falls back on the stop
 * name).
 *
 * @param {string} code
 * @param {{ mono?: number }} [options] `mono`: monotonic time, the age of the cache
 * @returns {Promise<{ code: string, name: string,
 *   routes: { route: string, headsigns: string[] }[],
 *   trips: Map<string, { route: string, headsign: string }> } | null>}
 */
export async function describeStop(code, { mono = performance.now() } = {}) {
  const cached = descriptions.get(code);
  // Monotonic age; a negative one is stale.
  if (cached && mono - cached.at >= 0 && mono - cached.at < DESCRIPTION_MAX_AGE_MS) {
    return cached.value;
  }
  const stop = stopByCode(code);
  // No request for a system Transitous does not load: nothing to describe.
  if (!stop || !transitousPrefixOf(stop)) return null;
  try {
    // Twenty departures cover every route of all but the busiest stops.
    const departures = await stopTimes(code, { count: 20 });
    // A route may call in both directions at a terminus or on a loop: keep
    // every direction, in order of appearance.
    const byRoute = new Map();
    const trips = new Map();
    for (const departure of departures) {
      const headsigns = byRoute.get(departure.route) ?? [];
      if (departure.headsign && !headsigns.includes(departure.headsign)) {
        headsigns.push(departure.headsign);
      }
      byRoute.set(departure.route, headsigns);
      trips.set(departure.tripId, { route: departure.route, headsign: departure.headsign });
    }
    const routes = [...byRoute]
      .map(([route, headsigns]) => ({ route, headsigns }))
      .sort((a, b) => a.route.localeCompare(b.route, 'en', { numeric: true }));
    const value = { code, name: stop.name, routes, trips };
    descriptions.set(code, { at: mono, value });
    return value;
  } catch (err) {
    logger.debug(`Stop ${code} could not be described: ${err.message}`);
    return cached?.value ?? null;
  }
}

/** The description already known for a stop, without any request. */
export function knownStop(code) {
  return descriptions.get(code)?.value ?? null;
}

/**
 * "6 → Downtown, 50 → Waterfront": the routes of a stop with their directions.
 * @param {{ routes: { route: string, headsigns: string[] }[] } | null} description
 */
export function formatRoutes(description) {
  return (description?.routes ?? [])
    .map(({ route, headsigns }) =>
      headsigns?.length ? `${route} → ${headsigns.join('/')}` : route,
    )
    .join(', ');
}

/**
 * The upcoming departures of a watched stop from Transitous, in the shape the
 * operator's real-time path produces (src/api/realtime.js `departuresFromFeed`),
 * so the devices, widgets and scenes do not care where the board came from.
 *
 * @param {{ id: string, routes: string[] }} stop
 * @param {{ now?: number }} [options]
 */
export async function scheduledDepartures(stop, { now = Date.now() } = {}) {
  const nowSeconds = Math.floor(now / 1000);
  // A stop always in error lets the others go first (src/api/http.js).
  const departures = await stopTimes(stop.id, { count: 10, takesTurns: true });
  return departures
    .filter((departure) => departure.time >= nowSeconds - 30)
    .filter(
      (departure) =>
        stop.routes.length === 0 || stop.routes.includes(normalizeRoute(departure.route)),
    )
    .map((departure) => ({
      route: departure.route,
      headsign: departure.headsign,
      tripId: departure.tripId,
      passage: departure.passage,
      planned: departure.planned,
      timetable: true,
      time: departure.time,
      minutes: Math.max(0, Math.floor((departure.time - nowSeconds) / 60)),
      delaySeconds: departure.delaySeconds,
      realtime: departure.realtime,
    }));
}

/**
 * The timetable stands in for the real time of a system whose feed is empty
 * (src/devices/stop.js): read at most every two minutes per stop, whatever
 * the refresh interval of the stop (Transitous asks to stay light; a
 * timetable does not move). The countdowns are recomputed at every call.
 * @type {Map<string, { mono: number, departures: object[] }>}
 */
const fallbacks = new Map();

/** The shortest time between two timetable reads of a stop standing in for the real time. */
export const FALLBACK_MAX_AGE_MS = 120_000;

/** Forget the timetables kept for the fallback (configuration change, tests). */
export function clearFallbackCache() {
  fallbacks.clear();
}

/**
 * `scheduledDepartures`, read at most every FALLBACK_MAX_AGE_MS per stop.
 * @param {{ id: string, routes: string[] }} stop
 * @param {{ now?: number, mono?: number }} [options] `mono` ages the cache
 */
export async function fallbackDepartures(
  stop,
  { now = Date.now(), mono = performance.now() } = {},
) {
  const key = `${stop.id}@${stop.routes.join('|')}`;
  const cached = fallbacks.get(key);
  const nowSeconds = Math.floor(now / 1000);
  if (cached && mono - cached.mono >= 0 && mono - cached.mono < FALLBACK_MAX_AGE_MS) {
    return cached.departures
      .filter((departure) => departure.time >= nowSeconds - 30)
      .map((departure) => ({
        ...departure,
        minutes: Math.max(0, Math.floor((departure.time - nowSeconds) / 60)),
      }));
  }
  const departures = await scheduledDepartures(stop, { now });
  fallbacks.set(key, { mono, departures });
  return departures;
}
