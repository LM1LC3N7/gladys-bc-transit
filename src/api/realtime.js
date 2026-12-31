// -----------------------------------------------------------------------------
// The operator's real-time feeds (GTFS-Realtime), read with the user's key —
// or without one when the operator publishes them in the open.
//
// Two consequences of how they are served shape this module:
//
//   - the predictions come as ONE TripUpdates feed per system (operator id):
//     each is read once per refresh interval, decoded for every watched stop
//     at once, and each stop takes its share from the cache of its system.
//     Watching ten stops of one system costs exactly what watching one does;
//     a system failing fails its own stops only. An operator answering stop by
//     stop instead (the TTC's NextBus, `NETWORK.realtime.stopFeed`) is read
//     once per interval and stop, translated to the same stop time updates;
//   - a bad key, a quota and a rate limit come back as HTTP errors: they are
//     turned into a bilingual message the user can act on
//     (`RealtimeApiError`), rather than a bare "HTTP 403".
//
// The key may travel in the URL (TransLink): no URL is ever logged whole.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import {
  MAX_ERROR_BODY_BYTES,
  readBody,
  readBodyJson,
  readBodyText,
  request,
  SourcePausedError,
} from './http.js';
import {
  GtfsRealtimeDecodeError,
  decodeTripUpdates,
  STOP_SCHEDULE_RELATIONSHIP,
  TRIP_SCHEDULE_RELATIONSHIP,
} from './gtfsRealtime.js';
import { stopPlatformId } from '../config.js';
import { NETWORK, operatorById } from '../network.js';
import { directionHeadsign, normalizeRoute, routeLabel, stopByCode } from './stops.js';
import { DeparturesUnavailableError, knownStop, tidyHeadsign } from './transitous.js';

const logger = createLogger({ name: 'realtime' });

// A prediction this far in the past is a vehicle that has left: the feed keeps
// a stop time update for a short while after the vehicle served the stop.
const DEPARTED_GRACE_SECONDS = 30;

// A feed whose header is older than this is not real-time any more: the
// operator's side has stalled. Its predictions are set aside (as for a feed
// without a trip: the timetable or "unknown"), and the logs say so once.
export const STALE_FEED_SECONDS = 10 * 60;

// The floor between two reads of the TripUpdates feed of a system. The server
// rebuilds each one about every 15 to 18 s (header timestamps 02:51:03,
// 02:51:21, 02:51:39 UTC for Kelowna on 2026-12-10, no Last-Modified): 30 s
// stays above the data, and is never read again sooner.
export const FEED_REBUILD_MS = 30_000;

// A network without a real-time feed (RTC Québec) never reads one: the label
// only has to exist.
const KEY = NETWORK.realtime?.keyLabel ?? { en: 'API key', fr: 'clé d’API' };

/** Error of the operator's API, with the explanation the user can act on. */
export class RealtimeApiError extends Error {
  /**
   * @param {string} message technical message, for the logs
   * @param {{ status?: number, userMessage?: { en: string, fr: string } }} [details]
   */
  constructor(message, { status, userMessage } = {}) {
    super(message);
    this.name = 'RealtimeApiError';
    this.status = status;
    this.userMessage = userMessage;
  }
}

export const MISSING_KEY_MESSAGE = {
  en: `No ${KEY.en}: create one on the ${NETWORK.operator} developer portal and paste it in the configuration.`,
  fr: `Aucune ${KEY.fr} : créez-en une sur le portail développeurs de ${NETWORK.operator} et collez-la dans la configuration.`,
};

/**
 * Turn a refused request into a RealtimeApiError carrying what to do about it.
 * The body is matched loosely and never echoed whole: it is the operator's,
 * not ours.
 *
 * @param {number} status
 * @param {string} body
 * @param {string} feed the feed name, for the logs
 * @returns {RealtimeApiError}
 */
export function realtimeErrorFor(status, body, feed) {
  const text = String(body ?? '').toLowerCase();
  const message = `${NETWORK.operator} ${feed} feed answered HTTP ${status}`;
  // An open feed has no key to refuse nor quota to exhaust: a refusal there
  // is the operator's side failing, which the next refresh may not see.
  const keyed = !NETWORK.realtime?.keyless;
  if (keyed && text.includes('quota')) {
    return new RealtimeApiError(`${message} (quota)`, {
      status,
      userMessage: {
        en: `The quota of your ${KEY.en} is used up. Raise the refresh intervals.`,
        fr: `Le quota de votre ${KEY.fr} est épuisé. Augmentez les intervalles de rafraîchissement.`,
      },
    });
  }
  if (status === 429) {
    return new RealtimeApiError(`${message} (rate limited)`, {
      status,
      userMessage: {
        en: 'The open data server is rate limiting requests right now: the next refresh will try again.',
        fr: 'Le serveur de données ouvertes limite les requêtes en ce moment : le prochain rafraîchissement réessaiera.',
      },
    });
  }
  if (keyed && (status === 401 || status === 403 || text.includes('key'))) {
    return new RealtimeApiError(`${message} (key refused)`, {
      status,
      userMessage: {
        en: `${NETWORK.operator} refused the API key: check it on the developer portal (${NETWORK.realtime?.portal}).`,
        fr: `${NETWORK.operator} a refusé la clé d’API : vérifiez-la sur le portail développeurs (${NETWORK.realtime?.portal}).`,
      },
    });
  }
  return new RealtimeApiError(message, { status });
}

/**
 * GET one feed with the user's key (none for an open feed).
 *
 * @param {{ api_key: string }} config
 * @param {string} url
 * @param {string} feed the feed name, for the logs and the errors
 * @param {string} accept the media type asked for
 * @returns {Promise<Response>} an OK response
 */
async function get(config, url, feed, accept) {
  if (!config.api_key && !NETWORK.realtime.keyless) {
    throw new RealtimeApiError('No API key configured', { userMessage: MISSING_KEY_MESSAGE });
  }
  const authorized = NETWORK.realtime.authorize(url, config.api_key);
  let response;
  try {
    response = await request(authorized.url, {
      headers: { ...authorized.headers, Accept: accept },
    });
  } catch (err) {
    if (err instanceof SourcePausedError) {
      const minutes = Math.max(1, Math.ceil(err.retryInMs / 60_000));
      throw new RealtimeApiError(`${NETWORK.operator} ${feed} feed: ${err.message}`, {
        userMessage: {
          en: `The open data server did not answer well lately: next try in ${minutes} min.`,
          fr: `Le serveur de données ouvertes a mal répondu ces derniers temps : prochain essai dans ${minutes} min.`,
        },
      });
    }
    // A network error message may quote the URL, and the URL may hold the key.
    throw new RealtimeApiError(
      `${NETWORK.operator} ${feed} feed unreachable: ${redact(err.message, config.api_key)}`,
    );
  }
  if (!response.ok) {
    const body = await readBodyText(response, MAX_ERROR_BODY_BYTES).catch(() => '');
    throw realtimeErrorFor(response.status, body, feed);
  }
  return response;
}

/**
 * GET one GTFS-Realtime feed, as bytes.
 *
 * @param {{ api_key: string }} config
 * @param {string} url
 * @param {string} feed the feed name, for the logs and the errors
 * @param {string} [accept] the Accept header
 * @returns {Promise<Uint8Array>}
 */
export async function readFeed(
  config,
  url,
  feed,
  // ETS answers 406 to a strict application/x-protobuf: its feeds are served
  // as application/protocol-buffer.
  accept = 'application/x-protobuf, application/octet-stream;q=0.9, */*;q=0.8',
) {
  const response = await get(config, url, feed, accept);
  return readBody(response);
}

/**
 * GET one text feed of the operator (the NextBus XML).
 *
 * @param {{ api_key: string }} config
 * @param {string} url
 * @param {string} feed the feed name, for the logs and the errors
 * @returns {Promise<string>}
 */
export async function readText(config, url, feed) {
  const response = await get(config, url, feed, 'text/xml');
  return readBodyText(response);
}

/**
 * GET one JSON feed of the operator (the TTC live alerts).
 *
 * @param {{ api_key: string }} config
 * @param {string} url
 * @param {string} feed the feed name, for the logs and the errors
 * @returns {Promise<any>}
 */
export async function readJson(config, url, feed) {
  const response = await get(config, url, feed, 'application/json');
  try {
    return await readBodyJson(response);
  } catch {
    throw new RealtimeApiError(
      `${NETWORK.operator} ${feed} feed answered something else than JSON`,
    );
  }
}

/**
 * A text with the key masked: what may reach the logs.
 * @param {string} text
 * @param {string} key
 */
export function redact(text, key) {
  const value = String(text ?? '');
  return key ? value.split(key).join('***') : value;
}

// --- Departures --------------------------------------------------------------

/**
 * The decoded feed of each operator id, shared by every stop of that system
 * for one refresh interval.
 * @type {Map<number, { at: number, mono: number, key: string, stopTimes: object[],
 *   timestamp?: number, entities: number }>}
 */
const feedCaches = new Map();
/** @type {Map<number, { key: string, promise: Promise<object> }>} */
const feedsInFlight = new Map();
/**
 * The last failed read of each system, kept for one refresh interval (a
 * negative cache): a feed gone (404, 410), an HTML page or a body that does
 * not decode is read once per cycle, never once per stop of the system.
 * `fallback` is the last good read standing in, when there is one.
 * @type {Map<number, { mono: number, key: string, error: Error, fallback?: object }>}
 */
const feedFailures = new Map();
/** The operator ids whose stale header was already logged. */
const staleFeedReported = new Set();
let missingRouteReported = false;

/**
 * Every stop the integration polls: the typed ones, but also the suggested
 * ones and the devices created from a suggestion, which the configuration
 * does not list. The decoder keeps the stop time updates of these stops only,
 * so the device registry hands them over (src/devices/index.js).
 * @type {{ id: string }[]}
 */
let polledStops = [];

/** @param {{ id: string }[]} stops every stop the devices poll */
export function setPolledStops(stops) {
  polledStops = stops;
}

/** Every stop the devices poll (the line status shows the lines of their systems). */
export function getPolledStops() {
  return polledStops;
}

/** Forget the cached feeds (configuration change, tests). */
export function clearRealtimeCache() {
  servedAgain.clear();
  stopFeeds.clear();
  feedCaches.clear();
  feedsInFlight.clear();
  feedFailures.clear();
  staleFeedReported.clear();
  missingRouteReported = false;
  polledStops = [];
}

/** The GTFS stop_ids of the watched stop codes: what the decoder keeps. */
function watchedStopIds(stops) {
  const ids = new Set();
  for (const stop of stops) {
    for (const id of stopByCode(stop.id)?.ids ?? []) ids.add(id);
  }
  return [...ids].sort();
}

/**
 * How long the last good read of a feed stands in for a feed served cut
 * short or empty. The Calgary open data portal publishes such a file for 30 s
 * to a minute or more, now and then (2026-10), while it rewrites it; the times
 * of the feed are absolute, so a reading of a few minutes still gives the
 * right waits.
 */
export const STALE_FEED_MAX_MS = 5 * 60_000;

/**
 * A system whose feed answered with its header and no trip at all: it
 * publishes no real time right now (the night of a small system), or the
 * server stopped serving its operator id (an id it does not know answers
 * exactly so). Never "no departure": the stop reads its timetable instead
 * when Transitous has it (src/devices/stop.js), else its departures are
 * unknown.
 */
export class NoRealtimeError extends RealtimeApiError {
  /** @param {number[]} operators */
  constructor(operators) {
    const names = operators.map((id) => operatorById(id)?.name ?? String(id)).join(', ');
    super(`No real-time trip in the feed of ${names}`, {
      userMessage: {
        en: `${names}: no service or an empty real-time feed right now, departures unknown.`,
        fr: `${names} : pas de service ou flux temps réel vide pour l’instant, passages inconnus.`,
      },
    });
    this.name = 'NoRealtimeError';
    this.operators = operators;
    // The server answers well, the system has no service right now (its
    // night) or an empty feed: the status line stays "connected"
    // (src/devices/outage.js, src/status.js).
    this.noService = true;
  }
}

/**
 * A system whose feed header is older than STALE_FEED_SECONDS: the operator's
 * side has stalled. Not "no service": the server is the one at fault, so the
 * status line says it is not answering well (no `noService`). Like
 * NoRealtimeError, the timetable stands in where Transitous has it.
 */
export class StaleFeedError extends NoRealtimeError {
  /**
   * @param {number[]} operators
   * @param {number} minutes the age of the oldest stale header
   */
  constructor(operators, minutes) {
    super(operators);
    const names = operators.map((id) => operatorById(id)?.name ?? String(id)).join(', ');
    this.name = 'StaleFeedError';
    this.message = `The real-time feed of ${names} is ${minutes} minutes old`;
    this.userMessage = {
      en: `${names}: the real-time feed has not been updated for ${minutes} min, departures unknown.`,
      fr: `${names} : le flux temps réel n’est plus mis à jour depuis ${minutes} min, passages inconnus.`,
    };
    this.noService = false;
  }
}

/**
 * Read and decode the feed of one operator id for every watched stop.
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {number} operator
 * @param {string[]} stopIds
 */
async function readTripUpdates(config, operator, stopIds) {
  const buffer = await readFeed(config, NETWORK.realtime.tripUpdatesUrl(operator), 'TripUpdates');
  // An empty body decodes as a feed without any trip: every board would go
  // blank.
  if (buffer.length === 0) throw new GtfsRealtimeDecodeError('empty feed');
  const decoded = decodeTripUpdates(buffer, stopIds);
  // A body without a header timestamp is not the feed (an error page served
  // with a 200, a cut file): never "no trip".
  if (!Number.isInteger(decoded.timestamp) || decoded.timestamp <= 0) {
    throw new GtfsRealtimeDecodeError('TripUpdates feed without a header timestamp');
  }
  logger.debug(
    `TripUpdates of ${operator}: ${buffer.length} bytes, ${decoded.entities} trip(s), ` +
      `${decoded.stopTimes.length} stop time(s) for ${stopIds.length} watched stop id(s)`,
  );
  return decoded;
}

/**
 * A failure the next request of the same cycle would only repeat: the feed
 * gone (404, 410, another 4xx), or a body that is not the feed (HTML, empty,
 * no header). A rate limit, a 5xx or a timeout pauses the source instead
 * (src/api/http.js), which then answers without any request.
 * @param {Error} err
 */
function isFeedGone(err) {
  if (err instanceof GtfsRealtimeDecodeError) return true;
  const status = /** @type {{ status?: number }} */ (err).status;
  return Number.isInteger(status) && status >= 400 && status < 500 && status !== 429;
}

/**
 * The decoded feed of one operator id, read at most once per refresh
 * interval whatever the number of stops asking, and once for concurrent
 * askers.
 *
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {number} operator
 * @param {{ now: number, mono: number, fresh: boolean, stops: { id: string }[] }} options
 */
function getOperatorFeed(config, operator, { now, mono, fresh, stops }) {
  const stopIds = watchedStopIds(stops);
  const key = `${config.api_key}\u0000${stopIds.join(',')}`;
  // A tenth of the interval of tolerance, like the poll schedule: the poll of
  // the last stop of a cycle must not trigger a second read of the feed. The
  // floor has the same tolerance: at the 30 s setting, the tick lands a few
  // ms before the cache is 30 s old, and must still read the feed.
  const maxAgeMs = Math.max(config.departures_poll_frequency * 1000, FEED_REBUILD_MS) * 0.9;
  const cached = feedCaches.get(operator);
  // The age of the cache is read on the monotonic clock (`mono`): a wall
  // clock set back must not keep an old feed "fresh" until it catches up.
  if (
    !fresh &&
    cached &&
    cached.key === key &&
    mono - cached.mono >= 0 &&
    mono - cached.mono < maxAgeMs
  ) {
    return Promise.resolve(cached);
  }
  const failed = feedFailures.get(operator);
  if (
    !fresh &&
    failed &&
    failed.key === key &&
    mono - failed.mono >= 0 &&
    mono - failed.mono < maxAgeMs
  ) {
    return failed.fallback ? Promise.resolve(failed.fallback) : Promise.reject(failed.error);
  }
  const inFlight = feedsInFlight.get(operator);
  if (!fresh && inFlight && inFlight.key === key) {
    return inFlight.promise;
  }
  const promise = readTripUpdates(config, operator, stopIds)
    .then((decoded) => {
      const feed = { at: now, mono, key, ...decoded };
      feedCaches.set(operator, feed);
      feedFailures.delete(operator);
      return feed;
    })
    .catch((err) => {
      const last = feedCaches.get(operator);
      const lastGood = last?.key === key ? last : null;
      if (
        err instanceof GtfsRealtimeDecodeError &&
        lastGood &&
        mono - lastGood.mono >= 0 &&
        mono - lastGood.mono < STALE_FEED_MAX_MS
      ) {
        // The cache keeps its age: the next cycle reads the feed again.
        logger.debug(`TripUpdates of ${operator}: ${err.message}, the last good read stands in`);
        feedFailures.set(operator, { mono, key, error: err, fallback: lastGood });
        return lastGood;
      }
      if (isFeedGone(err)) feedFailures.set(operator, { mono, key, error: err });
      throw err;
    })
    .finally(() => {
      if (feedsInFlight.get(operator)?.promise === promise) {
        feedsInFlight.delete(operator);
      }
    });
  feedsInFlight.set(operator, { key, promise });
  return promise;
}

/**
 * The decoded feeds of the systems of some stops, merged. Each system is its
 * own feed: one failing fails the stops it serves, never the others.
 *
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {{ now?: number, mono?: number, fresh?: boolean, stops?: { id: string }[],
 *   operators?: number[] }} [options]
 *   `fresh` skips the cache; `stops` the stops to decode (every polled one);
 *   `operators` the systems read (by default, those of `stops`)
 * @returns {Promise<{ stopTimes: object[], timestamp?: number,
 *   operators: Map<number, { feed?: object, error?: Error }> }>} rejected with
 *   the error of the first system when every system asked for failed
 */
export async function getTripUpdates(
  config,
  {
    now = Date.now(),
    mono = performance.now(),
    fresh = false,
    stops = [...config.watched.stops, ...polledStops],
    operators,
  } = {},
) {
  const wanted = operators ?? [
    ...new Set(stops.flatMap((stop) => stopByCode(stop.id)?.operators ?? [])),
  ];
  const results = await Promise.all(
    wanted.map((operator) =>
      getOperatorFeed(config, operator, { now, mono, fresh, stops }).then(
        (feed) => [operator, { feed }],
        (error) => [operator, { error }],
      ),
    ),
  );
  const byOperator = new Map(results);
  const feeds = results.map(([, result]) => result.feed).filter(Boolean);
  // Every system asked for failing: nothing to merge, the error goes on.
  if (results.length > 0 && feeds.length === 0) throw results[0][1].error;
  const timestamps = feeds.map((feed) => feed.timestamp).filter(Number.isInteger);
  return {
    stopTimes: feeds.flatMap((feed) => feed.stopTimes),
    // The oldest header: the one that says how fresh the merge is.
    timestamp: timestamps.length > 0 ? Math.min(...timestamps) : undefined,
    operators: byOperator,
  };
}

/**
 * The upcoming departures of one watched stop, soonest first, route filter
 * applied.
 *
 * A departure is a stop time update of the feed for one of the stop's
 * stop_ids, from a trip that is not cancelled, which the vehicle does not
 * skip, and which carries a time. The route comes from the trip's route_id
 * (the stop table names it); a feed that omits it is completed from the trips
 * Transitous saw at the stop, which also give the direction when the feed
 * does not.
 *
 * @param {{ stopTimes: object[] }} feed
 * @param {{ id: string, routes: string[] }} stop
 * @param {number} nowSeconds POSIX time
 * @returns {{ route: string, headsign: string, tripId: string | undefined,
 *   passage: string | undefined, planned: number,
 *   directionId: number | undefined, time: number, minutes: number,
 *   delaySeconds: number | undefined, realtime: boolean }[]}
 */
export function departuresFromFeed(feed, stop, nowSeconds) {
  const ids = new Set(stopByCode(stop.id)?.ids ?? []);
  const known = knownStop(stop.id);
  const trips = known?.trips;
  // A trip Transitous has not listed (later than the departures it gave)
  // still has its direction when its route goes one way only at the stop.
  const onlyHeadsign = (route) => {
    const headsigns = known?.routes?.find((entry) => entry.route === route)?.headsigns ?? [];
    return headsigns.length === 1 ? headsigns[0] : '';
  };
  const departures = [];
  for (const stopTime of feed.stopTimes) {
    if (!ids.has(stopTime.stopId)) continue;
    if (stopTime.tripScheduleRelationship === TRIP_SCHEDULE_RELATIONSHIP.CANCELED) continue;
    if (stopTime.scheduleRelationship === STOP_SCHEDULE_RELATIONSHIP.SKIPPED) continue;
    const event = stopTime.departure?.time ? stopTime.departure : stopTime.arrival;
    if (!event?.time) continue;
    if (event.time < nowSeconds - DEPARTED_GRACE_SECONDS) continue;
    const seen = trips?.get(stopTime.tripId);
    const route = routeLabel(stopTime.routeId) ?? seen?.route ?? '';
    if (!route && !missingRouteReported) {
      missingRouteReported = true;
      logger.warn('The real-time feed names no route for some trips: they show without a route.');
    }
    if (stop.routes.length > 0 && !stop.routes.includes(normalizeRoute(route))) continue;
    // A trip on a detour may come twice (ETS): as itself, and as the trip
    // modified, without a route. One departure, the one naming its route.
    const twin = departures.find(
      (departure) => stopTime.tripId && departure.tripId === stopTime.tripId,
    );
    if (twin) {
      if (!twin.route && route) twin.route = route;
      continue;
    }
    departures.push({
      route,
      // A feed naming the direction (NextBus) is the freshest word on it.
      headsign: stopTime.headsign
        ? tidyHeadsign(stopTime.headsign, route)
        : seen?.headsign ||
          tidyHeadsign(directionHeadsign(stopTime.routeId, stopTime.directionId), route) ||
          onlyHeadsign(route),
      tripId: stopTime.tripId,
      // A loop calls twice at the stop in one trip: the rank of the stop tells which.
      passage: stopTime.tripId && `${stopTime.tripId}|${stopTime.stopSequence ?? ''}`,
      // What the timetable, when it takes over, knows this call by.
      planned: event.time - (event.delay ?? 0),
      directionId: stopTime.directionId,
      time: event.time,
      minutes: Math.max(0, Math.floor((event.time - nowSeconds) / 60)),
      delaySeconds: event.delay,
      realtime: true,
    });
  }
  return departures.sort((a, b) => a.time - b.time);
}

/**
 * The predictions of one stop, for an operator read stop by stop
 * (`NETWORK.realtime.stopFeed`, the TTC's NextBus): at most once per refresh
 * interval and stop, and once for concurrent askers (the poll and a widget).
 * @type {Map<string, { at: number, feed?: object, promise?: Promise<object> }>}
 */
const stopFeeds = new Map();

/**
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {{ id: string }} stop
 * @param {{ now?: number }} [options]
 * @returns {Promise<{ stopTimes: object[] }>}
 */
export async function getStopFeed(config, stop, { now = Date.now() } = {}) {
  const { stopFeed } = NETWORK.realtime;
  const maxAgeMs = config.departures_poll_frequency * 1000 * 0.9;
  const cached = stopFeeds.get(stop.id);
  if (cached?.feed && now - cached.at < maxAgeMs) return cached.feed;
  if (cached?.promise) return cached.promise;
  const promise = readText(config, stopFeed.url(stop.id), 'Predictions')
    .then((text) => {
      const feed = stopFeed.parse(text, stop.id);
      stopFeeds.set(stop.id, { at: now, feed });
      return feed;
    })
    .catch((err) => {
      stopFeeds.delete(stop.id);
      throw err;
    });
  stopFeeds.set(stop.id, { at: now, promise });
  return promise;
}

/**
 * The retired stops the feed has named since the start: the operator serves them again,
 * an empty board there is "no departure" like anywhere else.
 * @type {Set<string>}
 */
const servedAgain = new Set();

/**
 * Throws for a stop the operator has removed (`retired`) while the feed has nothing for
 * it, whatever the route filter: an empty board would read "no upcoming departure".
 * @param {{ stopTimes: object[] }} feed
 * @param {{ id: string, routes: string[] }} stop
 * @param {number} nowSeconds
 */
function assertServed(feed, stop, nowSeconds) {
  if (!stopByCode(stop.id)?.retired || servedAgain.has(stop.id)) return;
  if (departuresFromFeed(feed, { ...stop, routes: [] }, nowSeconds).length === 0) {
    throw new DeparturesUnavailableError(stop.id);
  }
  servedAgain.add(stop.id);
}

/**
 * The upcoming departures of one watched stop (see `departuresFromFeed`),
 * from the feeds of the systems serving it, and only those: a stop of
 * Victoria never waits on the feed of Kelowna.
 *
 * Throws the error of a system of the stop whose feed failed (its board would
 * miss that system's buses), and a `NoRealtimeError` when every system of the
 * stop published no trip at all.
 *
 * @param {ReturnType<import('../config.js').normalizeConfig>} config
 * @param {{ id: string, routes: string[] }} stop
 * @param {{ now?: number, mono?: number, stops?: { id: string }[] }} [options]
 *   `now` dates the countdowns (wall clock), `mono` ages the cache
 */
export async function fetchDepartures(
  config,
  stop,
  { now = Date.now(), mono = performance.now(), stops } = {},
) {
  if (NETWORK.realtime.stopFeed) {
    const feed = await getStopFeed(config, stop, { now });
    return departuresFromFeed(feed, stop, Math.floor(now / 1000));
  }
  const operators = stopByCode(stop.id)?.operators ?? [];
  const merged = await getTripUpdates(config, {
    now,
    mono,
    operators,
    stops: stops ?? [...config.watched.stops, ...polledStops, stop],
  });
  const nowSeconds = Math.floor(now / 1000);
  const empty = [];
  let oldest = 0;
  const usable = [];
  for (const operator of operators) {
    const result = merged.operators.get(operator);
    if (result?.error) throw result.error;
    const feed = result?.feed;
    if (!feed) continue;
    // A header older than STALE_FEED_SECONDS: the operator's side has
    // stalled, its predictions are not real time any more. Like a feed
    // without a trip, it gives no departure (the timetable stands in, or the
    // board goes unknown), never old predictions served as live ones.
    const stale = Boolean(feed.timestamp) && nowSeconds - feed.timestamp > STALE_FEED_SECONDS;
    if (stale && !staleFeedReported.has(operator)) {
      staleFeedReported.add(operator);
      logger.warn(
        `The ${operatorById(operator)?.name ?? operator} feed is ` +
          `${Math.round((nowSeconds - feed.timestamp) / 60)} minutes old: ` +
          'its predictions are set aside until it moves again.',
      );
    }
    if (stale) oldest = Math.max(oldest, nowSeconds - feed.timestamp);
    if (feed.entities === 0 || stale) empty.push(operator);
    else usable.push(feed);
  }
  if (operators.length > 0 && empty.length === operators.length) {
    throw oldest > 0
      ? new StaleFeedError(empty, Math.round(oldest / 60))
      : new NoRealtimeError(empty);
  }
  const board =
    operators.length > 0 ? { stopTimes: usable.flatMap((feed) => feed.stopTimes) } : merged;
  assertServed(board, stop, nowSeconds);
  const departures = departuresFromFeed(board, stop, nowSeconds);
  logger.debug(`Stop ${stopPlatformId(stop)}: ${departures.length} departure(s)`);
  return departures;
}
