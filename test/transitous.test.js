// -----------------------------------------------------------------------------
// Transitous client: departures of a stop code, route labels, descriptions.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearFallbackCache,
  clearTransitousCache,
  describeStop,
  FALLBACK_MAX_AGE_MS,
  fallbackDepartures,
  hasTimetable,
  transitousPrefixOf,
  formatRoutes,
  gtfsId,
  knownStop,
  scheduledDepartures,
  stopTimes,
  tidyHeadsign,
  TransitousError,
} from '../src/api/transitous.js';
import { distanceMeters, stopByCode } from '../src/api/stops.js';
import { stopTimesPayload } from './helpers/fixtures.js';
import { NETWORK } from '../src/network.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

// UVic Exch Bay D.
const HOME = { lat: 48.46638, lon: -123.30899 };
const NOW = Date.UTC(2026, 9, 11, 16, 0, 0);

beforeEach(() => clearTransitousCache());
afterEach(() => restoreFetch());

test('Transitous ids give back the GTFS ids, whatever the system', () => {
  assert.equal(gtfsId('ca-bc-Victoria-Transit_100002'), '100002');
  assert.equal(gtfsId('ca-bc-Cowichan-Valley-Transit_100003'), '100003');
  assert.equal(
    gtfsId('20261209_18:40_ca-bc-Victoria-Transit_11739941:14580160:14828931'),
    '11739941:14580160:14828931',
  );
  assert.equal(gtfsId('ca-bc-Victoria-Transit_95-VIC'), '95-VIC');
  assert.equal(gtfsId('ca-on-London-Transit_1'), 'ca-on-London-Transit_1');
  assert.equal(gtfsId(undefined), '');
});

test('the Transitous feed of a stop is the one of its first system Transitous loads', () => {
  assert.equal(transitousPrefixOf(stopByCode('100002')), 'ca-bc-Victoria-Transit_');
  // Shared by Victoria and Cowichan Valley: Victoria, the first.
  assert.equal(transitousPrefixOf(stopByCode('100032')), 'ca-bc-Victoria-Transit_');
  // Kelowna is not loaded by Transitous: no timetable, no request.
  assert.equal(transitousPrefixOf(stopByCode('103079')), null);
  assert.equal(hasTimetable('103079'), false);
  assert.equal(hasTimetable('100002'), true);
  assert.equal(hasTimetable('000001'), false);
  assert.equal(transitousPrefixOf({ operators: [47, 10] }), 'ca-bc-Cowichan-Valley-Transit_');
});

test('a stop of a system Transitous does not load is never asked', async () => {
  const calls = stubFetch({ '/v5/stoptimes': stopTimesPayload(NOW, [{ minutes: 3 }]) });
  await assert.rejects(stopTimes('103079'), TransitousError);
  assert.equal(await describeStop('103079'), null);
  assert.equal(calls.length, 0);
});

test('the timetable standing in for the real time is read at most every two minutes', async () => {
  const calls = stubFetch({ '/v5/stoptimes': stopTimesPayload(NOW, [{ minutes: 3 }]) });
  const stop = { id: '101632', routes: [] };
  const first = await fallbackDepartures(stop, { now: NOW, mono: 1_000 });
  assert.deepEqual(
    first.map((departure) => [departure.minutes, departure.realtime]),
    [[3, false]],
  );
  // A minute later: no request, the countdown moves on.
  const later = await fallbackDepartures(stop, { now: NOW + 60_000, mono: 61_000 });
  assert.deepEqual(
    later.map((departure) => departure.minutes),
    [2],
  );
  assert.equal(calls.length, 1);
  // Gone past: dropped from the board.
  assert.deepEqual(await fallbackDepartures(stop, { now: NOW + 5 * 60_000, mono: 100_000 }), []);
  assert.equal(calls.length, 1);
  // Two minutes on the monotonic clock: read again; a clock gone back too.
  await fallbackDepartures(stop, { now: NOW, mono: 1_000 + FALLBACK_MAX_AGE_MS });
  assert.equal(calls.length, 2);
  await fallbackDepartures(stop, { now: NOW, mono: 0 });
  assert.equal(calls.length, 3);
  clearFallbackCache();
});

test('a stop code is asked by its GTFS id, with a User-Agent', async () => {
  const calls = stubFetch({ '/v5/stoptimes': stopTimesPayload(NOW, [{ minutes: 3 }]) });
  await stopTimes('101632');
  assert.match(calls[0].url, /stopId=ca-bc-Victoria-Transit_101632&n=10/);
  assert.match(calls[0].headers['User-Agent'], /^gladys-bc-transit\/.*github\.com/);
  // A platform is asked for itself.
  await stopTimes('100002');
  assert.match(calls[1].url, /stopId=ca-bc-Victoria-Transit_100002&n=10/);
  await assert.rejects(stopTimes('000001'), TransitousError);
});

test('the departures: route labels from the table, other bays and termini dropped', async () => {
  stubFetch({
    '/v5/stoptimes': stopTimesPayload(NOW, [
      { minutes: 3 },
      {
        minutes: 7,
        routeId: '2-VIC',
        shortName: '2',
        headsign: 'Downtown | Macewan',
        delayMinutes: 2,
      },
      // Transitous may answer for a group of stops: the other side of the
      // street is another sign.
      { minutes: 8, stopId: '5833' },
      { minutes: 9, cancelled: true },
      { minutes: 10, pickupType: 'NOT_ALLOWED' },
      // A route the table does not know: the short name, without its zeros.
      {
        minutes: 11,
        routeId: 'new',
        shortName: '0R5',
        headsign: 'Mount Royal U',
        realTime: true,
      },
    ]),
  });
  const departures = await stopTimes('101632');
  assert.deepEqual(
    departures.map(({ route, headsign, delaySeconds, realtime }) => [
      route,
      headsign,
      delaySeconds,
      realtime,
    ]),
    [
      ['17', 'Downtown', 0, false],
      ['2', 'Downtown | Macewan', 120, false],
      ['R5', 'Mount Royal U', 0, true],
    ],
  );
});

test('headsigns lose the route they repeat', () => {
  assert.equal(tidyHeadsign('3 Main/To Marine Dr Station', '3'), 'Main/To Marine Dr Station');
  assert.equal(tidyHeadsign('Canada Line To YVR-Airport', 'Canada Line'), 'YVR-Airport');
  assert.equal(tidyHeadsign('Mount Royal U', '17'), 'Mount Royal U');
  assert.equal(tidyHeadsign('17', '17'), '17');
  assert.equal(tidyHeadsign('Hospital ~ Hôpital', '45'), 'Hospital / Hôpital');
  assert.equal(tidyHeadsign('East - 114 Queens Quay East towards Carlaw', '114'), 'Carlaw');
  // ETS repeats the route: "9 Southgate". Capitals stay (no title casing).
  assert.equal(tidyHeadsign('9 Southgate', '9'), 'Southgate');
  assert.equal(tidyHeadsign('360 Lewis Farms Super Express', '360'), 'Lewis Farms Super Express');
  assert.equal(tidyHeadsign('UBC', '17'), 'UBC');
  // Sister headsigns (LTC, 2026-12-10): the branch letter is information, kept.
  assert.equal(
    tidyHeadsign('15A Huron Heights via Downtown', '15'),
    '15A Huron Heights via Downtown',
  );
  assert.equal(tidyHeadsign('Express to Masonville Mall', '90'), 'Express to Masonville Mall');
  assert.equal(tidyHeadsign('Argyle Mall via Hamilton', '3'), 'Argyle Mall via Hamilton');
  assert.equal(tidyHeadsign('Downtown', '17'), 'Downtown');
});

test('scheduled departures have the shape of the real-time board', async () => {
  stubFetch({
    '/v5/stoptimes': stopTimesPayload(NOW, [
      { minutes: -5 },
      { minutes: 4, routeId: '2-VIC', shortName: '2', headsign: 'Downtown | Macewan' },
      { minutes: 2 },
    ]),
  });
  const board = await scheduledDepartures({ id: '101632', routes: [] }, { now: NOW });
  assert.deepEqual(
    board.map(({ route, minutes, realtime, headsign }) => [route, minutes, realtime, headsign]),
    [
      ['17', 2, false, 'Downtown'],
      ['2', 4, false, 'Downtown | Macewan'],
    ],
  );
  const filtered = await scheduledDepartures({ id: '101632', routes: ['2'] }, { now: NOW });
  assert.deepEqual(
    filtered.map((departure) => departure.route),
    ['2'],
  );
});

test('a stop description is cached for a day, and survives a failed refresh', async () => {
  const calls = stubFetch({
    '/v5/stoptimes': stopTimesPayload(NOW, [
      { minutes: 1, routeId: '2-VIC', shortName: '2', headsign: 'Downtown | Macewan' },
      { minutes: 2 },
      { minutes: 3 },
    ]),
  });
  const description = await describeStop('101632', { mono: 1000 });
  assert.equal(formatRoutes(description), '2 → Downtown | Macewan, 17 → Downtown');
  assert.equal(description.name, 'Langford Exch (Jacklin Rd) Bay E');
  // The trips seen at the stop name the route of a bare real-time prediction.
  assert.deepEqual(description.trips.get('T0'), { route: '2', headsign: 'Downtown | Macewan' });
  await describeStop('101632', { mono: 1000 + 3_600_000 });
  assert.equal(calls.length, 1);
  assert.equal(knownStop('101632'), description);

  restoreFetch();
  stubFetch({ '/v5/stoptimes': { status: 503, body: 'down' } });
  const stale = await describeStop('101632', { mono: 1000 + 2 * 86_400_000 });
  assert.equal(stale, description);
  assert.equal(await describeStop('00000', { mono: 1000 }), null);
});

test('a route serving both directions lists both', async () => {
  stubFetch({
    '/v5/stoptimes': stopTimesPayload(NOW, [
      { minutes: 1, headsign: 'West' },
      { minutes: 2, headsign: 'East' },
      { minutes: 3, headsign: 'West' },
    ]),
  });
  assert.equal(formatRoutes(await describeStop('101632', { mono: 1000 })), '17 → West/East');
});

test('distances', () => {
  assert.equal(distanceMeters(HOME, HOME), 0);
  const oneKmNorth = { lat: HOME.lat + 1 / 111.2, lon: HOME.lon };
  assert.ok(Math.abs(distanceMeters(HOME, oneKmNorth) - 1000) < 5);
});

test('no headsign hook here: a direction letter is not moved', () => {
  assert.equal(NETWORK.tidyHeadsign, undefined);
  assert.equal(tidyHeadsign('W Mall', ''), 'W Mall');
  assert.equal(tidyHeadsign('', '10'), '');
});

test('a hostile headsign is cut and read in linear time', () => {
  const hostile = `a${' '.repeat(80_000)}b`;
  const started = performance.now();
  const value = tidyHeadsign(hostile, '10');
  assert.ok(performance.now() - started < 300, 'quadratic regex');
  assert.ok(value.length <= 200);
  assert.equal(tidyHeadsign(`x${' '.repeat(1000)}~ y`, '').length <= 200, true);
});

test('the stop description ages on the monotonic clock, never on the wall clock', async (t) => {
  const calls = stubFetch({ '/v5/stoptimes': stopTimesPayload(NOW, [{ minutes: 1 }]) });
  await describeStop('101632', { mono: 5_000_000 });
  // A wall clock jumping a day ahead ages nothing.
  t.mock.method(Date, 'now', () => NOW + 86_400_000 * 3);
  await describeStop('101632', { mono: 5_000_000 + 1000 });
  assert.equal(calls.length, 1);
  // A time before the recorded one is stale, never fresh.
  await describeStop('101632', { mono: 4_000_000 });
  assert.equal(calls.length, 2);
  await describeStop('101632', { mono: 4_000_000 + 2000 });
  assert.equal(calls.length, 2);
});

test('a 200 without a stopTimes list is an error, never "no departure"', async () => {
  for (const body of [{}, { error: 'overloaded' }, { stopTimes: null }]) {
    stubFetch({ '/v5/stoptimes': body });
    await assert.rejects(stopTimes('101632'), TransitousError, JSON.stringify(body));
    clearFallbackCache();
    await assert.rejects(
      fallbackDepartures({ id: '101632', routes: [] }, { now: NOW, mono: 1_000 }),
      TransitousError,
    );
  }
  // An empty list is a valid answer: no departure.
  stubFetch({ '/v5/stoptimes': { stopTimes: [] } });
  assert.deepEqual(await stopTimes('101632'), []);
  clearFallbackCache();
});

test('Transitous down: four stops read at once send one request, the 503 pauses the rest', async () => {
  const calls = stubFetch({ '/v5/stoptimes': { status: 503, body: 'down' } });
  const settled = await Promise.allSettled(
    ['100000', '100002', '100004', '101632'].map((code) => stopTimes(code)),
  );
  assert.equal(settled.filter((result) => result.status === 'rejected').length, 4);
  assert.equal(calls.length, 1);
});

/**
 * Transitous at a crossing: it answers for the stops around too, soonest first and
 * `n` at most, unless asked for this stop only (as measured on 2026-12-31).
 */
const crossing = (own) => (href) => {
  const query = new URL(href).searchParams;
  const alone = query.get('radius') === '1' && query.get('exactRadius') === 'true';
  const busy = Array.from({ length: 30 }, (_, i) => ({ minutes: 1 + 3 * i, stopId: 'busy' }));
  const listed = [...own, ...(alone ? [] : busy)].sort((a, b) => a.minutes - b.minutes);
  return stopTimesPayload(NOW, listed.slice(0, Number(query.get('n'))));
};

test('a quiet stop next to a busy one shows its own departures, in one request', async () => {
  // Majestic Dr at Hawthorne St, next to a busy stop.
  const own = [{ minutes: 125, stopId: stopByCode('101299').query[0] }];
  const calls = stubFetch({ '/v5/stoptimes': crossing(own) });
  assert.equal((await stopTimes('101299')).length, 1);
  assert.equal(calls.length, 1);
  assert.notEqual(formatRoutes(await describeStop('101299')), '');
});

test('a station is asked with its platforms, a code of several poles pole by pole', async () => {
  const stop = stopByCode('101299');
  const { ids, query } = stop;
  const calls = stubFetch({ '/v5/stoptimes': crossing([]) });
  const alone = () =>
    calls.splice(0).map(({ url }) => new URL(url).searchParams.get('exactRadius') === 'true');
  try {
    stop.ids = [...query, 'platform'];
    await stopTimes('101299');
    assert.deepEqual(alone(), [false]);
    stop.query = [...query, 'platform'];
    await stopTimes('101299');
    assert.deepEqual(alone(), [true, true]);
  } finally {
    Object.assign(stop, { ids, query });
  }
});
