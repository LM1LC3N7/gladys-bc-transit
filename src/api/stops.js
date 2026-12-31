// -----------------------------------------------------------------------------
// The stop table of the network: every stop code riders know, with its name,
// its position and the GTFS stop_ids behind it (gtfs/stops.json), and the
// route labels (gtfs/routes.json). Both are generated from the operator's
// static GTFS by `npm run update-stops` (see scripts/update-stops.mjs for why
// the table ships with the image).
//
// It answers, without any request:
//   - which stops are near this house          (stopsNear);
//   - which stops match "Douglas at Fort"       (searchStops);
//   - which stop_ids the real-time feed uses for the code on the sign
//                                                (stopByCode);
//   - what route a route_id of a feed is         (routeLabel).
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { NETWORK } from '../network.js';

const DATA_DIR = new URL('../../gtfs/', import.meta.url);

/**
 * `scheduleOnly`: the operator's real-time feed leaves the stop out (the TTC
 * publishes no prediction for its subway): its departures are the timetable.
 * `retired`: the GTFS has the stop no more. It is kept for the devices already
 * created, and never proposed.
 * `removed`: retired, and served under no other number either. A renumbered one
 * (`NETWORK.gtfs.renumbered`) is read by its new number: only its old one is gone.
 * `operators`: the operator ids of the systems serving the stop, the bigger
 * one first (85 stops are shared by two systems, a regional route ending
 * downtown).
 * @typedef {{ code: string, name: string, lat: number, lon: number,
 *   ids: string[], query: string[], scheduleOnly: boolean,
 *   operators: number[], retired: boolean, removed: boolean }} Stop
 */

/** @type {{ stops: Stop[], byCode: Map<string, Stop>, generated: string } | null} */
let table = null;
/** @type {{ routes: Record<string, string>, headsigns: Record<string, string[]> } | null} */
let routes = null;

/** The stop table, read on first use (960 KB of JSON: not at import time). */
function loadStops() {
  if (!table) {
    const raw = JSON.parse(readFileSync(new URL('stops.json', DATA_DIR), 'utf8'));
    const retired = new Set(raw.retired);
    const stops = raw.stops.map(([code, name, lat, lon, ids, query, scheduleOnly, operators]) => ({
      code,
      name,
      lat,
      lon,
      ids,
      query,
      scheduleOnly: scheduleOnly === 1,
      operators: Array.isArray(operators) ? operators : [],
      retired: retired.has(code),
      removed: retired.has(code) && !Object.hasOwn(NETWORK.gtfs.renumbered, code),
    }));
    table = {
      stops,
      byCode: new Map(stops.map((stop) => [stop.code, stop])),
      generated: raw.generated,
    };
  }
  return table;
}

function loadRoutes() {
  if (!routes) {
    const raw = JSON.parse(readFileSync(new URL('routes.json', DATA_DIR), 'utf8'));
    routes = { routes: raw.routes ?? {}, headsigns: raw.headsigns ?? {} };
  }
  return routes;
}

/** The date the stop table was generated, for the logs and the docs. */
export function stopTableDate() {
  return loadStops().generated;
}

/**
 * The stop behind a code, or null when the table does not know it (a typo, or
 * a stop opened after the table was generated).
 * @param {string} code
 * @returns {Stop | null}
 */
export function stopByCode(code) {
  const { byCode } = loadStops();
  const value = String(code).trim();
  const found = byCode.get(value);
  if (found) return found;
  // A code typed without its leading zeros, for a network whose codes have a
  // fixed length (MiWay, a sister: "477" for 0477). The BC codes are 6 digits, never padded.
  const digits = NETWORK.stopCodeDigits;
  if (digits && /^\d+$/.test(value) && value.length < digits) {
    return byCode.get(value.padStart(digits, '0')) ?? null;
  }
  return null;
}

/**
 * The label of a GTFS route_id ("6637" → "50", "13686" → "Canada Line"), or
 * null when the table does not know it.
 * @param {string | undefined} routeId
 */
export function routeLabel(routeId) {
  if (routeId === undefined || routeId === null) return null;
  return Object.hasOwn(loadRoutes().routes, String(routeId))
    ? loadRoutes().routes[String(routeId)]
    : null;
}

/**
 * Where the trips of a route go in one direction, as most of its trips say
 * ("Blink - to Langford"), or '' when the table does not know: the real-time
 * feed names the route and the direction of a trip, never its destination.
 * @param {string | undefined} routeId
 * @param {number | undefined} directionId 0 or 1
 */
export function directionHeadsign(routeId, directionId) {
  if (routeId === undefined || routeId === null) return '';
  if (directionId !== 0 && directionId !== 1) return '';
  const { headsigns } = loadRoutes();
  if (!Object.hasOwn(headsigns, String(routeId))) return '';
  const value = headsigns[String(routeId)]?.[directionId];
  return typeof value === 'string' ? value : '';
}

/**
 * Whether a stop belongs to one of the systems asked for; an empty list
 * stands for every system.
 * @param {Stop} stop
 * @param {number[]} operators
 */
export function servedBy(stop, operators) {
  return operators.length === 0 || stop.operators.some((id) => operators.includes(id));
}

/**
 * The operator ids of the systems serving a stop code ([] for a code the
 * table does not know).
 * @param {string} code
 * @returns {number[]}
 */
export function stopOperators(code) {
  return stopByCode(code)?.operators ?? [];
}

/**
 * A route as a filter compares it: upper case, without the leading zeros
 * some operators publish ("099" is the 99).
 * @param {string} route
 */
export function normalizeRoute(route) {
  return String(route ?? '')
    .trim()
    .replace(/^0+(?=.)/, '')
    .toUpperCase();
}

/**
 * Distance in meters between two points (haversine): enough precision to sort
 * the stops of a neighborhood.
 */
export function distanceMeters(a, b) {
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.asin(Math.sqrt(h)));
}

/**
 * The stops within `radiusMeters` of a point, closest first, the retired ones left out.
 * @param {{ lat: number, lon: number }} point
 * @param {number} radiusMeters
 * @param {{ operators?: number[] }} [options] the systems kept (all when empty)
 * @returns {(Stop & { distance: number })[]}
 */
export function stopsNear(point, radiusMeters, { operators = [] } = {}) {
  // A cheap box first: a degree of latitude is 111 km everywhere.
  const dLat = radiusMeters / 111_320;
  const dLon = radiusMeters / (111_320 * Math.cos((point.lat * Math.PI) / 180));
  return loadStops()
    .stops.filter(
      (stop) =>
        !stop.retired &&
        Math.abs(stop.lat - point.lat) <= dLat &&
        Math.abs(stop.lon - point.lon) <= dLon &&
        servedBy(stop, operators),
    )
    .map((stop) => ({ ...stop, distance: distanceMeters(point, stop) }))
    .filter((stop) => stop.distance <= radiusMeters)
    .sort((a, b) => a.distance - b.distance);
}

/** Lower case, without accents nor punctuation: "Côte-des-Neiges" matches "cote des neiges". */
export function fold(text) {
  return String(text)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .toLowerCase()
    .trim();
}

/**
 * The stops whose name holds every word of the query, or whose code is the
 * query: "legislature", "100002", "douglas fort". The retired ones are left out.
 * @param {string} query
 * @param {{ limit?: number, operators?: number[] }} [options] `operators`: the
 *   systems searched (all when empty); a stop code typed whole is always found
 * @returns {Stop[]}
 */
export function searchStops(query, { limit = 8, operators = [] } = {}) {
  const words = fold(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const known = stopByCode(query);
  const exact = known?.retired ? null : known;
  const folded = words.join(' ');
  // The best answers first: the stop named exactly so ("Rideau", the
  // station), then the names that start with the query, then the others.
  const rank = (stop) => {
    const name = fold(stop.name);
    if (name === folded) return 0;
    return name.startsWith(folded) ? 1 : 2;
  };
  const matches = loadStops()
    .stops.filter((stop) => {
      if (stop === exact || stop.retired) return false;
      if (!servedBy(stop, operators)) return false;
      const name = ` ${fold(stop.name)} `;
      return words.every((word) => name.includes(` ${word}`));
    })
    .map((stop) => ({ stop, rank: rank(stop) }))
    .sort((a, b) => a.rank - b.rank || a.stop.name.localeCompare(b.stop.name, 'fr'))
    .map(({ stop }) => stop);
  return [...(exact ? [exact] : []), ...matches].slice(0, limit);
}
